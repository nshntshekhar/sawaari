import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AdminSosAlert,
  AdminSosCounts,
  AdminSosQuery,
  SOS_STATUS,
  SosAlert,
  SosStatus,
  TripStatus,
  Uuid,
} from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import { DomainError } from '../../../common/errors/domain.error';
import {
  AcknowledgeSosInput,
  ISosRepository,
  ResolveSosRepositoryInput,
} from '../../../common/interfaces';
import { selectPoint, toInt, toIso, toIsoRequired } from '../../../database/row-mappers';

type Row = Record<string, unknown>;

/**
 * The hydrated alert.
 *
 * Who raised it is either a rider (users) or a driver (drivers -> users), so
 * the name and phone come from a union of the two rather than a join that
 * would have to be an outer join twice over. The counterpart is whoever else
 * was on the ride: the driver if a rider pressed the button, the rider if the
 * driver did.
 */
const COLUMNS = `
  s.id, s.trip_id, s.raised_by_type::text AS raised_by_type, s.raised_by_id,
  ${selectPoint('s.location', 'location')},
  s.status::text AS status, s.note, s.acknowledged_by_admin_id, s.acknowledged_at,
  s.resolved_at, s.resolution_note, s.created_at, s.updated_at,
  t.trip_code, t.city, t.status::text AS trip_status,
  COALESCE(ru.full_name, du.full_name) AS raised_by_name,
  COALESCE(ru.phone,     du.phone)     AS raised_by_phone,
  CASE WHEN s.raised_by_type = 'rider' THEN tdu.full_name ELSE tru.full_name END AS counterpart_name,
  CASE WHEN s.raised_by_type = 'rider' THEN tdu.phone     ELSE tru.phone     END AS counterpart_phone,
  v.registration_number,
  au.full_name AS acknowledged_by_name,
  EXTRACT(EPOCH FROM (COALESCE(s.resolved_at, now()) - s.created_at))::int AS seconds_open`;

const FROM = `
  FROM sos_alerts s
  LEFT JOIN trips   t   ON t.id  = s.trip_id
  LEFT JOIN users   ru  ON ru.id = s.raised_by_id AND s.raised_by_type = 'rider'
  LEFT JOIN drivers rd  ON rd.id = s.raised_by_id AND s.raised_by_type = 'driver'
  LEFT JOIN users   du  ON du.id = rd.user_id
  LEFT JOIN users   tru ON tru.id = t.rider_id
  LEFT JOIN drivers td  ON td.id  = t.driver_id
  LEFT JOIN users   tdu ON tdu.id = td.user_id
  LEFT JOIN vehicles v  ON v.id   = t.vehicle_id
  LEFT JOIN admin_users au ON au.id = s.acknowledged_by_admin_id`;

/** raised and acknowledged are the two an operator still has to do something about. */
const OPEN_STATUSES: SosStatus[] = ['raised', 'acknowledged'];

@Injectable()
export class PostgresSosRepository implements ISosRepository {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: Uuid): Promise<SosAlert | null> {
    const row = await this.db.queryOne<Row>(`SELECT ${COLUMNS} ${FROM} WHERE s.id = $1`, [id]);
    return row ? this.toAlert(row) : null;
  }

  async findAll(): Promise<SosAlert[]> {
    const rows = await this.db.query<Row>(`SELECT ${COLUMNS} ${FROM} ORDER BY s.created_at DESC`);
    return rows.map((row) => this.toAlert(row));
  }

  async findOneForAdmin(id: Uuid): Promise<AdminSosAlert | null> {
    const row = await this.db.queryOne<Row>(`SELECT ${COLUMNS} ${FROM} WHERE s.id = $1`, [id]);
    return row ? this.toAdminAlert(row) : null;
  }

  async findForAdmin(query: AdminSosQuery): Promise<AdminSosAlert[]> {
    const where: string[] = [];
    const params: unknown[] = [];

    const statuses = normaliseStatuses(query);
    if (statuses.length > 0) {
      params.push(statuses);
      where.push(`s.status = ANY($${params.length}::sos_status[])`);
    }

    /*
     * An alert raised outside a ride has no city, so a city-scoped operator
     * would never see it. That is the wrong failure for a panic button: an
     * unattributable alarm should reach somebody rather than nobody, so it is
     * shown to every operator regardless of scope.
     */
    if (query.cities && query.cities.length > 0) {
      params.push(query.cities);
      where.push(`(t.city = ANY($${params.length}::text[]) OR s.trip_id IS NULL)`);
    }

    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} ${FROM}
        ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
        -- Nobody on it, then somebody on it, then done. Within each, oldest
        -- first: an alert still waiting outranks one another operator already
        -- picked up, however long ago that one came in.
        ORDER BY CASE s.status WHEN 'raised' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END,
                 CASE WHEN s.status IN ('raised','acknowledged') THEN s.created_at END ASC,
                 s.created_at DESC
        LIMIT 200`,
      params,
    );
    return rows.map((row) => this.toAdminAlert(row));
  }

  async countByStatus(cities?: string[]): Promise<AdminSosCounts> {
    const scoped = cities && cities.length > 0;
    const rows = await this.db.query<{ status: string; n: string }>(
      `SELECT s.status::text AS status, count(*)::text AS n
         FROM sos_alerts s
         LEFT JOIN trips t ON t.id = s.trip_id
        ${scoped ? 'WHERE (t.city = ANY($1::text[]) OR s.trip_id IS NULL)' : ''}
        GROUP BY s.status`,
      scoped ? [cities] : [],
    );

    const byStatus = new Map(rows.map((row) => [row.status, Number(row.n)]));
    const get = (status: SosStatus): number => byStatus.get(status) ?? 0;

    return {
      raised: get('raised'),
      acknowledged: get('acknowledged'),
      resolved: get('resolved'),
      falseAlarm: get('false_alarm'),
      open: get('raised') + get('acknowledged'),
    };
  }

  async acknowledge(id: Uuid, input: AcknowledgeSosInput): Promise<AdminSosAlert> {
    return this.write(
      id,
      input.adminId,
      `UPDATE sos_alerts
          SET status = 'acknowledged', acknowledged_by_admin_id = $2
        WHERE id = $1`,
      [id, input.adminId],
      (current) => {
        if (current !== 'raised') {
          throw new DomainError(
            'SAWAARI_SOS_INVALID_TRANSITION',
            current === 'acknowledged'
              ? 'Another operator has already picked this alert up.'
              : `This alert is already ${current.replace('_', ' ')}.`,
            HttpStatus.CONFLICT,
          );
        }
      },
    );
  }

  async resolve(id: Uuid, input: ResolveSosRepositoryInput): Promise<AdminSosAlert> {
    return this.write(
      id,
      input.adminId,
      `UPDATE sos_alerts
          SET status = $3::sos_status, resolution_note = $4,
              -- An alert closed by somebody who never acknowledged it would
              -- have no operator against it; the schema refuses that, and this
              -- keeps the first responder's name where one is already set.
              acknowledged_by_admin_id = COALESCE(acknowledged_by_admin_id, $2)
        WHERE id = $1`,
      [id, input.adminId, input.falseAlarm ? 'false_alarm' : 'resolved', input.resolutionNote],
    );
  }

  /**
   * One write, in a transaction, with the operator set as the actor so the
   * audit trigger records who did it.
   *
   * The row is locked and re-read first: two operators answering the same
   * alarm at the same moment is exactly the case this table exists for, and
   * the second one should be told it is already handled rather than silently
   * overwriting the first. The transition rules themselves stay in
   * fn_sos_alerts_validate — this only turns its errors into ones an operator
   * can read.
   */
  private async write(
    id: Uuid,
    adminId: Uuid,
    sql: string,
    params: unknown[],
    precondition?: (currentStatus: SosStatus) => void,
  ): Promise<AdminSosAlert> {
    await this.db.transaction(
      async (client) => {
        const { rows } = await client.query<{ status: string }>(
          `SELECT status::text AS status FROM sos_alerts WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const current = rows[0];
        if (!current) throw DomainError.notFound('SOS alert', id);
        precondition?.(current.status as SosStatus);

        const result = await client.query(sql, params);
        if (result.rowCount === 0) throw DomainError.notFound('SOS alert', id);
      },
      { actorType: 'admin', actorId: adminId },
    );

    const updated = await this.findOneForAdmin(id);
    if (!updated) throw DomainError.notFound('SOS alert', id);
    return updated;
  }

  private toAlert(row: Row): SosAlert {
    const lon = row.location_lon as number | null;
    const lat = row.location_lat as number | null;
    return {
      id: String(row.id),
      tripId: (row.trip_id as string | null) ?? null,
      raisedByType: row.raised_by_type as SosAlert['raisedByType'],
      raisedById: String(row.raised_by_id),
      location: lon === null || lat === null ? null : { longitude: Number(lon), latitude: Number(lat) },
      status: row.status as SosStatus,
      note: (row.note as string | null) ?? null,
      acknowledgedByAdminId: (row.acknowledged_by_admin_id as string | null) ?? null,
      acknowledgedAt: toIso(row.acknowledged_at),
      resolvedAt: toIso(row.resolved_at),
      resolutionNote: (row.resolution_note as string | null) ?? null,
      createdAt: toIsoRequired(row.created_at),
      updatedAt: toIsoRequired(row.updated_at),
    };
  }

  private toAdminAlert(row: Row): AdminSosAlert {
    return {
      ...this.toAlert(row),
      raisedByName: (row.raised_by_name as string | null) ?? 'Unknown',
      raisedByPhone: (row.raised_by_phone as string | null) ?? '',
      tripCode: (row.trip_code as string | null) ?? null,
      city: (row.city as string | null) ?? null,
      tripStatus: (row.trip_status as TripStatus | null) ?? null,
      counterpartName: (row.counterpart_name as string | null) ?? null,
      counterpartPhone: (row.counterpart_phone as string | null) ?? null,
      vehicleRegistration: (row.registration_number as string | null) ?? null,
      acknowledgedByName: (row.acknowledged_by_name as string | null) ?? null,
      secondsOpen: toInt(row.seconds_open),
    };
  }
}

/** The inbox defaults to what still needs somebody. */
export function normaliseStatuses(query: AdminSosQuery): SosStatus[] {
  if (query.status) {
    const asked = Array.isArray(query.status) ? query.status : [query.status];
    return asked.filter((status) => SOS_STATUS.includes(status));
  }
  return query.includeClosed ? [] : OPEN_STATUSES;
}
