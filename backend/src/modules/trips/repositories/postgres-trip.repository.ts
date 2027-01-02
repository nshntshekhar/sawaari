import { Injectable } from '@nestjs/common';
import {
  AcceptTripInput,
  AdminTrip,
  AdminTripQuery,
  CancelTripInput,
  CompleteTripInput,
  CreateTripInput,
  Paginated,
  Trip,
  TripDetails,
  TripQuery,
  TripLocation,
  TripStatus,
  TripStatusHistoryEntry,
  Uuid,
} from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import {
  pointParam,
  requireGeoPoint,
  selectPoint,
  toGeoPoint,
  toInt,
  toIso,
  toIsoRequired,
  toMoney,
  toNumber,
  toText,
} from '../../../database/row-mappers';
import { DomainError } from '../../../common/errors/domain.error';
import { ITripRepository } from '../../../common/interfaces';

type Row = Record<string, unknown>;

const COLUMNS = `
  t.id, t.trip_code, t.ride_request_id, t.rider_id, t.driver_id, t.vehicle_id, t.vehicle_type_id, t.city,
  t.pickup_address, ${selectPoint('t.pickup_location', 'pickup')},
  t.drop_address, ${selectPoint('t.drop_location', 'drop')},
  t.actual_drop_address, ${selectPoint('t.actual_drop_location', 'actual_drop')},
  t.status, t.otp, t.otp_verified_at, t.requested_at, t.accepted_at, t.arrived_at, t.started_at,
  t.completed_at, t.cancelled_at, t.cancelled_by_type, t.cancelled_by_id, t.cancellation_reason,
  t.estimated_distance_km, t.estimated_duration_minutes, t.distance_km, t.duration_minutes,
  t.waiting_minutes, t.fare_rule_id, t.surge_multiplier, t.base_fare, t.distance_fare, t.time_fare,
  t.waiting_charge, t.night_surcharge, t.surge_amount, t.platform_fee, t.promo_code_id,
  t.discount_amount, t.total_fare, t.commission_percent, t.commission_amount, t.gst_on_commission,
  t.driver_earning, t.payment_method, t.payment_status, t.created_at, t.updated_at`;

/**
 * The rider, driver, vehicle and vehicle type a trip is rendered with, built
 * in the database as jsonb so one round trip returns a whole TripDetails.
 * Shared by findDetails and findManyForAdmin so the two can never disagree
 * about what a hydrated trip looks like.
 */
const DETAIL_COLUMNS = `
  jsonb_build_object(
    'id', ru.id, 'fullName', ru.full_name, 'phone', ru.phone,
    'profilePhotoUrl', ru.profile_photo_url, 'ratingAverage', ru.rating_average
  ) AS rider,
  CASE WHEN d.id IS NULL THEN NULL ELSE jsonb_build_object(
    'id', d.id, 'userId', d.user_id, 'fullName', du.full_name, 'phone', du.phone,
    'profilePhotoUrl', du.profile_photo_url, 'ratingAverage', d.rating_average,
    'totalTrips', d.total_trips,
    'vehicle', CASE WHEN v.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v.id, 'driverId', v.driver_id, 'vehicleTypeId', v.vehicle_type_id,
      'registrationNumber', v.registration_number, 'make', v.make, 'model', v.model,
      'colour', v.colour, 'manufactureYear', v.manufacture_year, 'status', v.status,
      'rcNumber', v.rc_number, 'rcExpiry', v.rc_expiry,
      'insurancePolicyNumber', v.insurance_policy_number, 'insuranceExpiry', v.insurance_expiry,
      'permitNumber', v.permit_number, 'permitExpiry', v.permit_expiry,
      'fitnessExpiry', v.fitness_expiry, 'pucExpiry', v.puc_expiry,
      'createdAt', v.created_at, 'updatedAt', v.updated_at,
      'vehicleType', jsonb_build_object(
        'id', vvt.id, 'code', vvt.code, 'name', vvt.name, 'tagline', vvt.tagline,
        'description', vvt.description, 'iconKey', vvt.icon_key,
        'seatCapacity', vvt.seat_capacity, 'displayOrder', vvt.display_order,
        'isActive', vvt.is_active)
    ) END
  ) END AS driver,
  jsonb_build_object(
    'id', vt.id, 'code', vt.code, 'name', vt.name, 'tagline', vt.tagline,
    'description', vt.description, 'iconKey', vt.icon_key,
    'seatCapacity', vt.seat_capacity, 'displayOrder', vt.display_order,
    'isActive', vt.is_active
  ) AS vehicle_type`;

const DETAIL_JOINS = `
       FROM trips t
       JOIN users ru ON ru.id = t.rider_id
       JOIN vehicle_types vt ON vt.id = t.vehicle_type_id
  LEFT JOIN drivers d ON d.id = t.driver_id
  LEFT JOIN users du ON du.id = d.user_id
  LEFT JOIN vehicles v ON v.id = t.vehicle_id
  LEFT JOIN vehicle_types vvt ON vvt.id = v.vehicle_type_id`;

/** Matches the mock; see ITripRepository.findLocations for why there is one. */
const DEFAULT_LOCATION_LIMIT = 500;

/**
 * The trips table as it really is.
 *
 * Notice how little logic is here: double booking, legal transitions, the OTP
 * gate, pricing on completion and the status history are all enforced by
 * triggers in database/schema.sql. This repository issues the statement and
 * lets the database refuse — DatabaseService turns a SAWAARI_* exception into
 * the same DomainError the mock throws.
 */
@Injectable()
export class PostgresTripRepository implements ITripRepository {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: Uuid): Promise<Trip | null> {
    const row = await this.db.queryOne<Row>(`SELECT ${COLUMNS} FROM trips t WHERE t.id = $1`, [id]);
    return row ? this.toTrip(row) : null;
  }

  async findAll(): Promise<Trip[]> {
    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM trips t ORDER BY t.requested_at DESC LIMIT 500`,
    );
    return rows.map((row) => this.toTrip(row));
  }

  async findByTripCode(tripCode: string): Promise<Trip | null> {
    const row = await this.db.queryOne<Row>(`SELECT ${COLUMNS} FROM trips t WHERE t.trip_code = $1`, [
      tripCode,
    ]);
    return row ? this.toTrip(row) : null;
  }

  async findDetails(id: Uuid): Promise<TripDetails | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS}, ${DETAIL_COLUMNS} ${DETAIL_JOINS} WHERE t.id = $1`,
      [id],
    );
    return row ? this.toDetails(row) : null;
  }

  private toDetails(row: Row): TripDetails {
    return {
      ...this.toTrip(row),
      rider: row.rider as TripDetails['rider'],
      driver: (row.driver ?? null) as TripDetails['driver'],
      vehicleType: row.vehicle_type as TripDetails['vehicleType'],
    };
  }

  async findActiveForDriver(driverId: Uuid): Promise<Trip | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM trips t
        WHERE t.driver_id = $1 AND trip_status_is_live(t.status) LIMIT 1`,
      [driverId],
    );
    return row ? this.toTrip(row) : null;
  }

  async findActiveForRider(riderId: Uuid): Promise<Trip | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM trips t
        WHERE t.rider_id = $1 AND trip_status_is_live(t.status) LIMIT 1`,
      [riderId],
    );
    return row ? this.toTrip(row) : null;
  }

  async findAwaitingDispatch(): Promise<Trip[]> {
    // Oldest first: the rider who has been staring at the screen longest.
    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM trips t
        WHERE t.status = 'requested' AND t.driver_id IS NULL
        ORDER BY t.requested_at ASC
        LIMIT 200`,
    );
    return rows.map((row) => this.toTrip(row));
  }

  async findMany(query: TripQuery): Promise<Paginated<Trip>> {
    const page = Math.max(query.page ?? 1, 1);
    const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), 100);
    const statuses = query.status
      ? Array.isArray(query.status)
        ? query.status
        : [query.status]
      : null;

    const params = [
      query.riderId ?? null,
      query.driverId ?? null,
      statuses,
      query.fromDate ?? null,
      query.toDate ?? null,
      pageSize,
      (page - 1) * pageSize,
    ];

    const where = `
      WHERE ($1::uuid IS NULL OR t.rider_id = $1)
        AND ($2::uuid IS NULL OR t.driver_id = $2)
        AND ($3::text[] IS NULL OR t.status::text = ANY($3))
        AND ($4::timestamptz IS NULL OR t.requested_at >= $4)
        AND ($5::timestamptz IS NULL OR t.requested_at <= $5)`;

    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM trips t ${where} ORDER BY t.requested_at DESC LIMIT $6 OFFSET $7`,
      params,
    );
    const countRow = await this.db.queryOne<Row>(
      `SELECT count(*)::int AS total FROM trips t ${where}`,
      params.slice(0, 5),
    );

    const total = toInt(countRow?.total);
    return {
      items: rows.map((row) => this.toTrip(row)),
      page,
      pageSize,
      total,
      totalPages: Math.max(Math.ceil(total / pageSize), 1),
    };
  }

  async findManyForAdmin(query: AdminTripQuery): Promise<Paginated<AdminTrip>> {
    const page = Math.max(query.page ?? 1, 1);
    const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), 200);
    const statuses = query.status
      ? Array.isArray(query.status)
        ? query.status
        : [query.status]
      : null;
    const search = query.search?.trim() ? `%${query.search.trim()}%` : null;

    const params = [
      query.riderId ?? null,
      query.driverId ?? null,
      statuses,
      query.fromDate ?? null,
      query.toDate ?? null,
      query.cities && query.cities.length > 0 ? query.cities : null,
      search,
      pageSize,
      (page - 1) * pageSize,
    ];

    // ILIKE on names and phones is fine at pilot scale. When the trips table
    // outgrows it this becomes a trigram index, not a different query shape.
    const where = `
      WHERE ($1::uuid IS NULL OR t.rider_id = $1)
        AND ($2::uuid IS NULL OR t.driver_id = $2)
        AND ($3::text[] IS NULL OR t.status::text = ANY($3))
        AND ($4::timestamptz IS NULL OR t.requested_at >= $4)
        AND ($5::timestamptz IS NULL OR t.requested_at <= $5)
        AND ($6::text[] IS NULL OR t.city = ANY($6))
        AND ($7::text IS NULL OR t.trip_code ILIKE $7 OR ru.full_name ILIKE $7
             OR ru.phone ILIKE $7 OR du.full_name ILIKE $7 OR du.phone ILIKE $7
             OR v.registration_number ILIKE $7)`;

    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS}, ${DETAIL_COLUMNS},
              ${selectPoint('d.current_location', 'driver_current')},
              d.location_updated_at AS driver_location_updated_at
       ${DETAIL_JOINS} ${where}
        ORDER BY t.requested_at DESC
        LIMIT $8 OFFSET $9`,
      params,
    );
    const countRow = await this.db.queryOne<Row>(
      `SELECT count(*)::int AS total ${DETAIL_JOINS} ${where}`,
      params.slice(0, 7),
    );

    const total = toInt(countRow?.total);
    return {
      items: rows.map((row) => ({
        ...this.toDetails(row),
        driverLocation: toGeoPoint(row, 'driver_current'),
        driverLocationUpdatedAt: toIso(row.driver_location_updated_at),
      })),
      page,
      pageSize,
      total,
      totalPages: Math.max(Math.ceil(total / pageSize), 1),
    };
  }

  async findDetailsForAdmin(id: Uuid): Promise<AdminTrip | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS}, ${DETAIL_COLUMNS},
              ${selectPoint('d.current_location', 'driver_current')},
              d.location_updated_at AS driver_location_updated_at
       ${DETAIL_JOINS} WHERE t.id = $1`,
      [id],
    );
    if (!row) return null;
    return {
      ...this.toDetails(row),
      driverLocation: toGeoPoint(row, 'driver_current'),
      driverLocationUpdatedAt: toIso(row.driver_location_updated_at),
    };
  }

  async findLocations(tripId: Uuid, limit = DEFAULT_LOCATION_LIMIT): Promise<TripLocation[]> {
    /*
     * Oldest first, so the console can draw the polyline in order. The limit is
     * a guard rather than paging: a ride pinging every four seconds for an hour
     * is nine hundred rows, and a map with nine hundred points on it is not a
     * map anybody reads. If a trail ever needs to be complete, that is an
     * export, not a screen.
     */
    const rows = await this.db.query<Row>(
      `SELECT l.id, l.trip_id, l.driver_id, ${selectPoint('l.location', 'location')},
              l.bearing, l.speed_kmph, l.accuracy_m, l.recorded_at
         FROM trip_locations l
        WHERE l.trip_id = $1
        ORDER BY l.recorded_at, l.id
        LIMIT $2`,
      [tripId, limit],
    );
    return rows.map((row) => ({
      id: toInt(row.id),
      tripId: String(row.trip_id),
      driverId: String(row.driver_id),
      location: {
        longitude: Number(row.location_lon),
        latitude: Number(row.location_lat),
      },
      bearing: row.bearing === null ? null : Number(row.bearing),
      speedKmph: row.speed_kmph === null ? null : Number(row.speed_kmph),
      accuracyM: row.accuracy_m === null ? null : Number(row.accuracy_m),
      recordedAt: toIsoRequired(row.recorded_at),
    }));
  }

  async findStatusHistory(tripId: Uuid): Promise<TripStatusHistoryEntry[]> {
    const rows = await this.db.query<Row>(
      `SELECT h.id, h.trip_id, h.from_status, h.to_status, h.changed_by_type, h.changed_by_id,
              ${selectPoint('h.location', 'location')}, h.note, h.created_at
         FROM trip_status_history h
        WHERE h.trip_id = $1
        -- Chronological, not insertion order: the demo writes a trip's history
        -- after the fact, and a timeline sorted by id would show it backwards.
        ORDER BY h.created_at, h.id`,
      [tripId],
    );
    return rows.map((row) => ({
      id: toInt(row.id),
      tripId: String(row.trip_id),
      fromStatus: (row.from_status ?? null) as TripStatus | null,
      toStatus: row.to_status as TripStatus,
      changedByType: row.changed_by_type as TripStatusHistoryEntry['changedByType'],
      changedById: toText(row.changed_by_id),
      location: toGeoPoint(row, 'location'),
      note: toText(row.note),
      createdAt: toIsoRequired(row.created_at),
    }));
  }

  async create(input: CreateTripInput): Promise<Trip> {
    const row = await this.db.queryOne<Row>(
      `WITH inserted AS (
         INSERT INTO trips (
           ride_request_id, rider_id, vehicle_type_id, city,
           pickup_address, pickup_location, drop_address, drop_location,
           estimated_distance_km, estimated_duration_minutes, surge_multiplier,
           payment_method, promo_code_id
         ) VALUES (
           $1, $2, $3, $4,
           $5, ${pointParam(6, 7)}, $8, ${pointParam(9, 10)},
           $11, $12, $13, $14, $15
         ) RETURNING *
       )
       SELECT ${COLUMNS} FROM inserted t`,
      [
        input.rideRequestId ?? null,
        input.riderId,
        input.vehicleTypeId,
        input.city,
        input.pickupAddress,
        input.pickupLocation.longitude,
        input.pickupLocation.latitude,
        input.dropAddress,
        input.dropLocation.longitude,
        input.dropLocation.latitude,
        input.estimatedDistanceKm,
        input.estimatedDurationMinutes,
        input.surgeMultiplier,
        input.paymentMethod,
        input.promoCodeId ?? null,
      ],
    );
    return this.toTrip(row as Row);
  }

  async updateStatus(id: Uuid, status: TripStatus): Promise<Trip> {
    return this.update(id, `UPDATE trips SET status = $2 WHERE id = $1`, [id, status]);
  }

  async accept(id: Uuid, input: AcceptTripInput): Promise<Trip> {
    return this.update(
      id,
      `UPDATE trips SET status = 'accepted', driver_id = $2, vehicle_id = $3, accepted_at = now()
        WHERE id = $1`,
      [id, input.driverId, input.vehicleId],
      { actorType: 'driver', actorId: input.driverId },
    );
  }

  async markArrived(id: Uuid): Promise<Trip> {
    return this.update(id, `UPDATE trips SET status = 'arrived', arrived_at = now() WHERE id = $1`, [
      id,
    ]);
  }

  async verifyOtpAndStart(id: Uuid, otp: string): Promise<Trip> {
    const trip = await this.findById(id);
    if (!trip) throw DomainError.notFound('Trip', id);
    if (trip.otp !== otp) throw DomainError.otpMismatch(trip.tripCode);

    return this.update(
      id,
      `UPDATE trips SET otp_verified_at = now(), status = 'in_progress', started_at = now()
        WHERE id = $1`,
      [id],
      { actorType: 'driver', actorId: trip.driverId },
    );
  }

  async complete(id: Uuid, input: CompleteTripInput): Promise<Trip> {
    // Nothing about money is set here. trg_trips_30_price prices the trip.
    return this.update(
      id,
      `UPDATE trips SET
          status = 'completed',
          completed_at = now(),
          distance_km = $2,
          duration_minutes = $3,
          waiting_minutes = COALESCE($4, waiting_minutes),
          actual_drop_address = COALESCE($5, drop_address),
          actual_drop_location = COALESCE(
            CASE WHEN $6::float8 IS NULL THEN NULL ELSE ${pointParam(6, 7)} END, drop_location),
          payment_status = CASE WHEN payment_method = 'cash' THEN 'success'::payment_status ELSE payment_status END
        WHERE id = $1`,
      [
        id,
        input.distanceKm,
        input.durationMinutes,
        input.waitingMinutes ?? null,
        input.actualDropAddress ?? null,
        input.actualDropLocation?.longitude ?? null,
        input.actualDropLocation?.latitude ?? null,
      ],
    );
  }

  async cancel(id: Uuid, input: CancelTripInput): Promise<Trip> {
    return this.update(
      id,
      `UPDATE trips SET status = 'cancelled', cancelled_at = now(),
              cancelled_by_type = $2, cancelled_by_id = $3, cancellation_reason = $4
        WHERE id = $1`,
      [id, input.cancelledByType, input.cancelledById, input.reason ?? null],
      { actorType: input.cancelledByType, actorId: input.cancelledById },
    );
  }

  // -- internals -----------------------------------------------------------

  private async update(
    id: Uuid,
    sql: string,
    params: readonly unknown[],
    context: { actorType?: Trip['cancelledByType']; actorId?: string | null } = {},
  ): Promise<Trip> {
    return this.db.transaction(async (client) => {
      const result = await client.query(sql, params as unknown[]);
      if (result.rowCount === 0) throw DomainError.notFound('Trip', id);

      const { rows } = await client.query<Row>(`SELECT ${COLUMNS} FROM trips t WHERE t.id = $1`, [id]);
      const row = rows[0];
      if (!row) throw DomainError.notFound('Trip', id);
      return this.toTrip(row);
    }, { actorType: context.actorType ?? 'system', actorId: context.actorId ?? null });
  }

  private toTrip(row: Row): Trip {
    return {
      id: String(row.id),
      tripCode: String(row.trip_code),
      rideRequestId: toText(row.ride_request_id),
      riderId: String(row.rider_id),
      driverId: toText(row.driver_id),
      vehicleId: toText(row.vehicle_id),
      vehicleTypeId: String(row.vehicle_type_id),
      city: String(row.city),
      pickupAddress: String(row.pickup_address),
      pickupLocation: requireGeoPoint(row, 'pickup'),
      dropAddress: String(row.drop_address),
      dropLocation: requireGeoPoint(row, 'drop'),
      actualDropAddress: toText(row.actual_drop_address),
      actualDropLocation: toGeoPoint(row, 'actual_drop'),
      status: row.status as TripStatus,
      otp: String(row.otp),
      otpVerifiedAt: toIso(row.otp_verified_at),
      requestedAt: toIsoRequired(row.requested_at),
      acceptedAt: toIso(row.accepted_at),
      arrivedAt: toIso(row.arrived_at),
      startedAt: toIso(row.started_at),
      completedAt: toIso(row.completed_at),
      cancelledAt: toIso(row.cancelled_at),
      cancelledByType: (row.cancelled_by_type ?? null) as Trip['cancelledByType'],
      cancelledById: toText(row.cancelled_by_id),
      cancellationReason: toText(row.cancellation_reason),
      estimatedDistanceKm: toNumber(row.estimated_distance_km),
      estimatedDurationMinutes: toInt(row.estimated_duration_minutes),
      distanceKm: toNumber(row.distance_km),
      durationMinutes: toInt(row.duration_minutes),
      waitingMinutes: toInt(row.waiting_minutes),
      fareRuleId: toText(row.fare_rule_id),
      surgeMultiplier: toNumber(row.surge_multiplier, 1),
      baseFare: toMoney(row.base_fare),
      distanceFare: toMoney(row.distance_fare),
      timeFare: toMoney(row.time_fare),
      waitingCharge: toMoney(row.waiting_charge),
      nightSurcharge: toMoney(row.night_surcharge),
      surgeAmount: toMoney(row.surge_amount),
      platformFee: toMoney(row.platform_fee),
      promoCodeId: toText(row.promo_code_id),
      discountAmount: toMoney(row.discount_amount),
      totalFare: toMoney(row.total_fare),
      commissionPercent: toNumber(row.commission_percent),
      commissionAmount: toMoney(row.commission_amount),
      gstOnCommission: toMoney(row.gst_on_commission),
      driverEarning: toMoney(row.driver_earning),
      paymentMethod: row.payment_method as Trip['paymentMethod'],
      paymentStatus: row.payment_status as Trip['paymentStatus'],
      createdAt: toIsoRequired(row.created_at),
      updatedAt: toIsoRequired(row.updated_at),
    };
  }
}
