import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AdminSosAlert,
  AdminSosCounts,
  AdminSosQuery,
  MIN_SOS_RESOLUTION_LENGTH,
  SosAlert,
  SosStatus,
  Uuid,
} from '@sawaari/shared';
import { DomainError } from '../../../common/errors/domain.error';
import {
  AcknowledgeSosInput,
  ISosRepository,
  ResolveSosRepositoryInput,
} from '../../../common/interfaces';
import { fixtureStore } from '../../../fixtures';
import { normaliseStatuses } from './postgres-sos.repository';

/**
 * sos_alerts in memory, with the rules fn_sos_alerts_validate enforces.
 *
 * Reproduced here rather than trusted to the service layer, for the same
 * reason the trip and offer mocks do it: a mock that allows something the
 * database refuses lets a bug reach production looking green. The ones that
 * matter are that an alert has to be picked up before it can be closed, that
 * an acknowledgement records an operator, and that closing one needs a
 * reason.
 */
@Injectable()
export class MockSosRepository implements ISosRepository {
  private get store() {
    return fixtureStore();
  }

  async findById(id: Uuid): Promise<SosAlert | null> {
    return this.store.sosAlerts.find((alert) => alert.id === id) ?? null;
  }

  async findAll(): Promise<SosAlert[]> {
    return [...this.store.sosAlerts];
  }

  async findOneForAdmin(id: Uuid): Promise<AdminSosAlert | null> {
    const alert = this.store.sosAlerts.find((candidate) => candidate.id === id);
    return alert ? this.hydrate(alert) : null;
  }

  async findForAdmin(query: AdminSosQuery): Promise<AdminSosAlert[]> {
    const statuses = normaliseStatuses(query);
    const cities = query.cities ?? [];

    return this.store.sosAlerts
      .filter((alert) => statuses.length === 0 || statuses.includes(alert.status))
      .map((alert) => this.hydrate(alert))
      // An alert with no ride has no city. It goes to everybody rather than
      // nobody — the same call the SQL makes.
      .filter((alert) => cities.length === 0 || alert.city === null || cities.includes(alert.city))
      .sort(byUrgency);
  }

  async countByStatus(cities?: string[]): Promise<AdminSosCounts> {
    const visible = this.store.sosAlerts
      .map((alert) => this.hydrate(alert))
      .filter(
        (alert) => !cities || cities.length === 0 || alert.city === null || cities.includes(alert.city),
      );

    const count = (status: SosStatus): number =>
      visible.filter((alert) => alert.status === status).length;

    return {
      raised: count('raised'),
      acknowledged: count('acknowledged'),
      resolved: count('resolved'),
      falseAlarm: count('false_alarm'),
      open: count('raised') + count('acknowledged'),
    };
  }

  async acknowledge(id: Uuid, input: AcknowledgeSosInput): Promise<AdminSosAlert> {
    const alert = this.require(id);

    if (alert.status !== 'raised') {
      throw new DomainError(
        'SAWAARI_SOS_INVALID_TRANSITION',
        `This alert is already ${alert.status.replace('_', ' ')}.`,
        HttpStatus.CONFLICT,
      );
    }

    alert.status = 'acknowledged';
    alert.acknowledgedByAdminId = input.adminId;
    alert.acknowledgedAt = new Date().toISOString();
    alert.updatedAt = alert.acknowledgedAt;
    return this.hydrate(alert);
  }

  async resolve(id: Uuid, input: ResolveSosRepositoryInput): Promise<AdminSosAlert> {
    const alert = this.require(id);

    if (alert.status !== 'acknowledged') {
      throw new DomainError(
        'SAWAARI_SOS_INVALID_TRANSITION',
        alert.status === 'raised'
          ? 'Acknowledge this alert before closing it — somebody has to have looked at it.'
          : `This alert is already ${alert.status.replace('_', ' ')}.`,
        HttpStatus.CONFLICT,
      );
    }
    if (input.resolutionNote.trim().length < MIN_SOS_RESOLUTION_LENGTH) {
      throw new DomainError(
        'SAWAARI_SOS_NO_REASON',
        `Say what it turned out to be, in at least ${MIN_SOS_RESOLUTION_LENGTH} characters.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    alert.status = input.falseAlarm ? 'false_alarm' : 'resolved';
    alert.resolutionNote = input.resolutionNote.trim();
    alert.resolvedAt = new Date().toISOString();
    alert.updatedAt = alert.resolvedAt;
    alert.acknowledgedByAdminId = alert.acknowledgedByAdminId ?? input.adminId;
    return this.hydrate(alert);
  }

  private require(id: Uuid): SosAlert {
    const alert = this.store.sosAlerts.find((candidate) => candidate.id === id);
    if (!alert) throw DomainError.notFound('SOS alert', id);
    return alert;
  }

  /** The same joins the SQL does, against the fixture arrays. */
  private hydrate(alert: SosAlert): AdminSosAlert {
    const trip = alert.tripId ? this.store.trips.find((row) => row.id === alert.tripId) : undefined;

    const riderOf = (userId: string | null | undefined) =>
      userId ? this.store.users.find((user) => user.id === userId) : undefined;
    const driverUserOf = (driverId: string | null | undefined) => {
      const driver = driverId ? this.store.drivers.find((row) => row.id === driverId) : undefined;
      return driver ? this.store.users.find((user) => user.id === driver.userId) : undefined;
    };

    const raisedBy =
      alert.raisedByType === 'rider' ? riderOf(alert.raisedById) : driverUserOf(alert.raisedById);
    const counterpart =
      alert.raisedByType === 'rider' ? driverUserOf(trip?.driverId) : riderOf(trip?.riderId);

    const vehicle = trip?.vehicleId
      ? this.store.vehicles.find((row) => row.id === trip.vehicleId)
      : undefined;
    const acknowledgedBy = alert.acknowledgedByAdminId
      ? this.store.adminUsers.find((admin) => admin.id === alert.acknowledgedByAdminId)
      : undefined;

    const closedAt = alert.resolvedAt ? Date.parse(alert.resolvedAt) : Date.now();

    return {
      ...alert,
      raisedByName: raisedBy?.fullName ?? 'Unknown',
      raisedByPhone: raisedBy?.phone ?? '',
      tripCode: trip?.tripCode ?? null,
      city: trip?.city ?? null,
      tripStatus: trip?.status ?? null,
      counterpartName: counterpart?.fullName ?? null,
      counterpartPhone: counterpart?.phone ?? null,
      vehicleRegistration: vehicle?.registrationNumber ?? null,
      acknowledgedByName: acknowledgedBy?.fullName ?? null,
      secondsOpen: Math.max(0, Math.round((closedAt - Date.parse(alert.createdAt)) / 1000)),
    };
  }
}

/**
 * Nobody on it, then somebody on it, then done — and oldest first within each
 * group. An alert still waiting for anybody outranks one another operator has
 * already picked up, however long ago that one came in. Closed alerts fall to
 * the bottom, newest first, because they are history.
 */
function byUrgency(a: AdminSosAlert, b: AdminSosAlert): number {
  const rank = (status: AdminSosAlert['status']): number =>
    status === 'raised' ? 0 : status === 'acknowledged' ? 1 : 2;
  const ra = rank(a.status);
  const rb = rank(b.status);
  if (ra !== rb) return ra - rb;
  if (ra === 2) return b.createdAt.localeCompare(a.createdAt);
  return a.createdAt.localeCompare(b.createdAt);
}
