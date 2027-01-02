import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AcceptTripInput,
  ActorType,
  AdminTrip,
  AdminTripQuery,
  CancelTripInput,
  CompleteTripInput,
  CreateTripInput,
  canTransition,
  isLiveTripStatus,
  Paginated,
  Trip,
  TripDetails,
  TripQuery,
  TripLocation,
  TripStatus,
  TripStatusHistoryEntry,
  Uuid,
} from '@sawaari/shared';
import { DomainError } from '../../../common/errors/domain.error';
import { ITripRepository } from '../../../common/interfaces';
import { fixtureStore } from '../../../fixtures';
import { PricingService } from '../../pricing/pricing.service';

const TRIP_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Matches the Postgres implementation; see the interface for why there is one. */
const DEFAULT_LOCATION_LIMIT = 500;

/**
 * The in-memory stand-in for the trips table AND for its triggers.
 *
 * Every rule the schema enforces is reproduced here — double booking, legal
 * transitions, the OTP gate, pricing on completion, status history, driver
 * availability, counters — because a mock that is more permissive than the
 * database is worse than no mock: it lets a bug reach production looking
 * green. test/trips.repository.spec.ts asserts the two behave the same.
 */
@Injectable()
export class MockTripRepository implements ITripRepository {
  private history: TripStatusHistoryEntry[] = [];
  private historySeq = 1;

  constructor(private readonly pricing: PricingService) {}

  private get store() {
    return fixtureStore();
  }

  // -- reads ---------------------------------------------------------------

  async findById(id: Uuid): Promise<Trip | null> {
    return this.store.trips.find((trip) => trip.id === id) ?? null;
  }

  async findAll(): Promise<Trip[]> {
    return [...this.store.trips];
  }

  async findByTripCode(tripCode: string): Promise<Trip | null> {
    return this.store.trips.find((trip) => trip.tripCode === tripCode) ?? null;
  }

  async findDetails(id: Uuid): Promise<TripDetails | null> {
    const trip = await this.findById(id);
    if (!trip) return null;

    const rider = this.store.users.find((user) => user.id === trip.riderId);
    const vehicleType = this.store.vehicleTypes.find((type) => type.id === trip.vehicleTypeId);
    if (!rider || !vehicleType) return null;

    return {
      ...trip,
      rider: {
        id: rider.id,
        fullName: rider.fullName,
        phone: rider.phone,
        profilePhotoUrl: rider.profilePhotoUrl,
        ratingAverage: rider.ratingAverage,
      },
      driver: trip.driverId ? this.driverProfile(trip.driverId) : null,
      vehicleType,
    };
  }

  async findActiveForDriver(driverId: Uuid): Promise<Trip | null> {
    return (
      this.store.trips.find((trip) => trip.driverId === driverId && isLiveTripStatus(trip.status)) ??
      null
    );
  }

  async findActiveForRider(riderId: Uuid): Promise<Trip | null> {
    return (
      this.store.trips.find((trip) => trip.riderId === riderId && isLiveTripStatus(trip.status)) ??
      null
    );
  }

  async findAwaitingDispatch(): Promise<Trip[]> {
    return this.store.trips
      .filter((trip) => trip.status === 'requested' && trip.driverId === null)
      .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
  }

  async findMany(query: TripQuery): Promise<Paginated<Trip>> {
    const statuses = query.status
      ? Array.isArray(query.status)
        ? query.status
        : [query.status]
      : null;

    const matched = this.store.trips
      .filter((trip) => (query.riderId ? trip.riderId === query.riderId : true))
      .filter((trip) => (query.driverId ? trip.driverId === query.driverId : true))
      .filter((trip) => (statuses ? statuses.includes(trip.status) : true))
      .filter((trip) =>
        query.fromDate ? Date.parse(trip.requestedAt) >= Date.parse(query.fromDate) : true,
      )
      .filter((trip) => (query.toDate ? Date.parse(trip.requestedAt) <= Date.parse(query.toDate) : true))
      .sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));

    const page = Math.max(query.page ?? 1, 1);
    const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), 100);

    return {
      items: matched.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: matched.length,
      totalPages: Math.max(Math.ceil(matched.length / pageSize), 1),
    };
  }

  async findManyForAdmin(query: AdminTripQuery): Promise<Paginated<AdminTrip>> {
    const statuses = query.status
      ? Array.isArray(query.status)
        ? query.status
        : [query.status]
      : null;
    const needle = query.search?.trim().toLowerCase() ?? '';

    const matched = this.store.trips
      .filter((trip) => (query.riderId ? trip.riderId === query.riderId : true))
      .filter((trip) => (query.driverId ? trip.driverId === query.driverId : true))
      .filter((trip) => (statuses ? statuses.includes(trip.status) : true))
      .filter((trip) =>
        query.cities && query.cities.length > 0 ? query.cities.includes(trip.city) : true,
      )
      .filter((trip) =>
        query.fromDate ? Date.parse(trip.requestedAt) >= Date.parse(query.fromDate) : true,
      )
      .filter((trip) =>
        query.toDate ? Date.parse(trip.requestedAt) <= Date.parse(query.toDate) : true,
      )
      .filter((trip) => (needle ? this.matchesSearch(trip, needle) : true))
      .sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));

    const page = Math.max(query.page ?? 1, 1);
    const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), 200);

    const items: AdminTrip[] = [];
    for (const trip of matched.slice((page - 1) * pageSize, page * pageSize)) {
      const details = await this.findDetails(trip.id);
      if (!details) continue;
      const driver = trip.driverId
        ? this.store.drivers.find((row) => row.id === trip.driverId)
        : undefined;
      items.push({
        ...details,
        driverLocation: driver?.currentLocation ?? null,
        driverLocationUpdatedAt: driver?.locationUpdatedAt ?? null,
      });
    }

    return {
      items,
      page,
      pageSize,
      total: matched.length,
      totalPages: Math.max(Math.ceil(matched.length / pageSize), 1),
    };
  }

  async findDetailsForAdmin(id: Uuid): Promise<AdminTrip | null> {
    const details = await this.findDetails(id);
    if (!details) return null;
    const driver = details.driverId
      ? this.store.drivers.find((row) => row.id === details.driverId)
      : undefined;
    return {
      ...details,
      driverLocation: driver?.currentLocation ?? null,
      driverLocationUpdatedAt: driver?.locationUpdatedAt ?? null,
    };
  }

  /** Trip code, rider name or phone, driver name or phone, or the plate. */
  private matchesSearch(trip: Trip, needle: string): boolean {
    const rider = this.store.users.find((user) => user.id === trip.riderId);
    const driver = trip.driverId
      ? this.store.drivers.find((row) => row.id === trip.driverId)
      : undefined;
    const driverUser = driver
      ? this.store.users.find((user) => user.id === driver.userId)
      : undefined;
    const vehicle = trip.vehicleId
      ? this.store.vehicles.find((row) => row.id === trip.vehicleId)
      : undefined;

    return [
      trip.tripCode,
      rider?.fullName,
      rider?.phone,
      driverUser?.fullName,
      driverUser?.phone,
      vehicle?.registrationNumber,
    ]
      .filter((value): value is string => typeof value === 'string')
      .some((value) => value.toLowerCase().includes(needle));
  }

  async findStatusHistory(tripId: Uuid): Promise<TripStatusHistoryEntry[]> {
    return this.history.filter((entry) => entry.tripId === tripId);
  }

  async findLocations(tripId: Uuid, limit = DEFAULT_LOCATION_LIMIT): Promise<TripLocation[]> {
    return this.store.tripLocations
      .filter((point) => point.tripId === tripId)
      .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
      .slice(0, limit);
  }

  // -- writes --------------------------------------------------------------

  async create(input: CreateTripInput): Promise<Trip> {
    // trg_trips_20_prevent_double_booking
    const riderClash = await this.findActiveForRider(input.riderId);
    if (riderClash) throw DomainError.riderBusy(input.riderId, riderClash.tripCode);

    const now = new Date().toISOString();
    const trip: Trip = {
      id: randomUUID(),
      tripCode: this.generateTripCode(),
      rideRequestId: input.rideRequestId ?? null,
      riderId: input.riderId,
      driverId: null,
      vehicleId: null,
      vehicleTypeId: input.vehicleTypeId,
      city: input.city,
      pickupAddress: input.pickupAddress,
      pickupLocation: input.pickupLocation,
      dropAddress: input.dropAddress,
      dropLocation: input.dropLocation,
      actualDropAddress: null,
      actualDropLocation: null,
      status: 'requested',
      otp: this.generateOtp(),
      otpVerifiedAt: null,
      requestedAt: now,
      acceptedAt: null,
      arrivedAt: null,
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
      cancelledByType: null,
      cancelledById: null,
      cancellationReason: null,
      estimatedDistanceKm: input.estimatedDistanceKm,
      estimatedDurationMinutes: input.estimatedDurationMinutes,
      distanceKm: 0,
      durationMinutes: 0,
      waitingMinutes: 0,
      fareRuleId: null,
      surgeMultiplier: input.surgeMultiplier,
      baseFare: 0,
      distanceFare: 0,
      timeFare: 0,
      waitingCharge: 0,
      nightSurcharge: 0,
      surgeAmount: 0,
      platformFee: 0,
      promoCodeId: input.promoCodeId ?? null,
      discountAmount: 0,
      totalFare: 0,
      commissionPercent: 0,
      commissionAmount: 0,
      gstOnCommission: 0,
      driverEarning: 0,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    this.store.trips.push(trip);
    this.recordHistory(trip, null, 'requested', 'rider', trip.riderId);
    return trip;
  }

  async updateStatus(id: Uuid, status: TripStatus): Promise<Trip> {
    const trip = await this.require(id);
    this.assertTransition(trip, status);
    // A trip only starts once the rider's OTP has been verified. Going through
    // verifyOtpAndStart is the supported path; this guards the generic one.
    if (status === 'in_progress' && trip.otpVerifiedAt === null) {
      throw DomainError.otpNotVerified(trip.tripCode);
    }
    return this.applyStatus(trip, status, 'system', null);
  }

  async accept(id: Uuid, input: AcceptTripInput): Promise<Trip> {
    const trip = await this.require(id);
    this.assertTransition(trip, 'accepted');

    const clash = await this.findActiveForDriver(input.driverId);
    if (clash && clash.id !== trip.id) {
      throw DomainError.driverBusy(input.driverId, clash.tripCode);
    }

    trip.driverId = input.driverId;
    trip.vehicleId = input.vehicleId;
    trip.acceptedAt = new Date().toISOString();
    return this.applyStatus(trip, 'accepted', 'driver', input.driverId);
  }

  async markArrived(id: Uuid): Promise<Trip> {
    const trip = await this.require(id);
    this.assertTransition(trip, 'arrived');
    trip.arrivedAt = new Date().toISOString();
    return this.applyStatus(trip, 'arrived', 'driver', trip.driverId);
  }

  async verifyOtpAndStart(id: Uuid, otp: string): Promise<Trip> {
    const trip = await this.require(id);
    this.assertTransition(trip, 'in_progress');

    if (trip.otp !== otp) throw DomainError.otpMismatch(trip.tripCode);

    const now = new Date().toISOString();
    trip.otpVerifiedAt = now;
    trip.startedAt = now;
    return this.applyStatus(trip, 'in_progress', 'driver', trip.driverId);
  }

  async complete(id: Uuid, input: CompleteTripInput): Promise<Trip> {
    const trip = await this.require(id);
    this.assertTransition(trip, 'completed');

    const completedAt = new Date().toISOString();
    trip.distanceKm = input.distanceKm;
    trip.durationMinutes = input.durationMinutes;
    trip.waitingMinutes = input.waitingMinutes ?? 0;
    trip.actualDropAddress = input.actualDropAddress ?? trip.dropAddress;
    trip.actualDropLocation = input.actualDropLocation ?? trip.dropLocation;
    trip.completedAt = completedAt;

    // trg_trips_30_price — the database prices the ride, so the mock does too.
    const fare = await this.pricing.calculateFare({
      city: trip.city,
      vehicleTypeId: trip.vehicleTypeId,
      distanceKm: trip.distanceKm,
      durationMinutes: trip.durationMinutes,
      waitingMinutes: trip.waitingMinutes,
      surgeMultiplier: trip.surgeMultiplier,
      promoCodeId: trip.promoCodeId,
      at: completedAt,
    });
    Object.assign(trip, fare);

    const commission = await this.pricing.calculateCommission(
      trip.city,
      trip.vehicleTypeId,
      fare.totalFare,
      completedAt,
    );
    Object.assign(trip, commission);

    trip.paymentStatus = trip.paymentMethod === 'cash' ? 'success' : 'pending';
    return this.applyStatus(trip, 'completed', 'driver', trip.driverId);
  }

  async cancel(id: Uuid, input: CancelTripInput): Promise<Trip> {
    const trip = await this.require(id);
    this.assertTransition(trip, 'cancelled');

    trip.cancelledAt = new Date().toISOString();
    trip.cancelledByType = input.cancelledByType;
    trip.cancelledById = input.cancelledById;
    trip.cancellationReason = input.reason ?? null;
    return this.applyStatus(trip, 'cancelled', input.cancelledByType, input.cancelledById);
  }

  // -- internals -----------------------------------------------------------

  private async require(id: Uuid): Promise<Trip> {
    const trip = await this.findById(id);
    if (!trip) throw DomainError.notFound('Trip', id);
    return trip;
  }

  /** trg_trips_10_validate_transition. */
  private assertTransition(trip: Trip, next: TripStatus): void {
    if (!canTransition(trip.status, next)) {
      throw DomainError.invalidTransition(trip.tripCode, trip.status, next);
    }
  }

  /** trg_trips_50_after_change: history, availability and counters. */
  private applyStatus(
    trip: Trip,
    status: TripStatus,
    actorType: ActorType,
    actorId: Uuid | null,
  ): Trip {
    const previous = trip.status;
    trip.status = status;
    trip.updatedAt = new Date().toISOString();
    this.recordHistory(trip, previous, status, actorType, actorId);

    if (trip.driverId) {
      const driver = this.store.drivers.find((candidate) => candidate.id === trip.driverId);
      if (driver) {
        if (['accepted', 'arrived', 'in_progress'].includes(status)) {
          driver.availability = 'on_trip';
        } else if (['completed', 'cancelled'].includes(status) && driver.availability === 'on_trip') {
          driver.availability = 'online';
        }

        if (status === 'completed') {
          driver.totalTrips += 1;
          driver.totalEarnings = Math.round((driver.totalEarnings + trip.driverEarning) * 100) / 100;
        }
      }
    }

    if (status === 'completed') {
      const rider = this.store.users.find((user) => user.id === trip.riderId);
      if (rider) rider.totalTrips += 1;

      if (trip.promoCodeId && trip.discountAmount > 0) {
        const promo = this.store.promoCodes.find((candidate) => candidate.id === trip.promoCodeId);
        if (promo) promo.timesUsed += 1;
      }
    }

    if (trip.rideRequestId && status === 'accepted') {
      const request = this.store.rideRequests.find(
        (candidate) => candidate.id === trip.rideRequestId,
      );
      if (request && request.status === 'searching') {
        request.status = 'matched';
        request.matchedTripId = trip.id;
      }
    }

    return trip;
  }

  private recordHistory(
    trip: Trip,
    from: TripStatus | null,
    to: TripStatus,
    actorType: ActorType,
    actorId: Uuid | null,
  ): void {
    this.history.push({
      id: this.historySeq++,
      tripId: trip.id,
      fromStatus: from,
      toStatus: to,
      changedByType: actorType,
      changedById: actorId,
      location: to === 'completed' ? (trip.actualDropLocation ?? trip.dropLocation) : null,
      note: to === 'cancelled' ? trip.cancellationReason : null,
      createdAt: new Date().toISOString(),
    });
  }

  private driverProfile(driverId: Uuid): TripDetails['driver'] {
    const driver = this.store.drivers.find((candidate) => candidate.id === driverId);
    if (!driver) return null;
    const user = this.store.users.find((candidate) => candidate.id === driver.userId);
    if (!user) return null;

    const vehicle = this.store.vehicles.find((candidate) => candidate.id === driver.activeVehicleId);
    const vehicleType = vehicle
      ? this.store.vehicleTypes.find((type) => type.id === vehicle.vehicleTypeId)
      : undefined;

    return {
      id: driver.id,
      userId: driver.userId,
      fullName: user.fullName,
      phone: user.phone,
      profilePhotoUrl: user.profilePhotoUrl,
      ratingAverage: driver.ratingAverage,
      totalTrips: driver.totalTrips,
      vehicle: vehicle && vehicleType ? { ...vehicle, vehicleType } : null,
    };
  }

  private generateTripCode(): string {
    let code = 'SWR-';
    for (let i = 0; i < 6; i += 1) {
      code += TRIP_CODE_ALPHABET[Math.floor(Math.random() * TRIP_CODE_ALPHABET.length)];
    }
    return code;
  }

  private generateOtp(): string {
    return String(1 + Math.floor(Math.random() * 9999)).padStart(4, '0');
  }
}
