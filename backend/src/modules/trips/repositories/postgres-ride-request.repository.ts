import { Injectable } from '@nestjs/common';
import { RideRequest, RideRequestStatus, Uuid } from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import {
  pointParam,
  requireGeoPoint,
  selectPoint,
  toInt,
  toIsoRequired,
  toMoney,
  toNumber,
  toText,
} from '../../../database/row-mappers';
import { DomainError } from '../../../common/errors/domain.error';
import { IRideRequestRepository } from '../../../common/interfaces';

type Row = Record<string, unknown>;
type NewRideRequest = Omit<RideRequest, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'matchedTripId'>;

const COLUMNS = `
  r.id, r.rider_id, r.vehicle_type_id, r.city,
  r.pickup_address, ${selectPoint('r.pickup_location', 'pickup')},
  r.drop_address, ${selectPoint('r.drop_location', 'drop')},
  r.estimated_distance_km, r.estimated_duration_minutes, r.estimated_fare, r.surge_multiplier,
  r.payment_method, r.promo_code_id, r.status, r.search_radius_metres, r.drivers_notified,
  r.dispatch_attempts, r.matched_trip_id, r.cancellation_reason, r.expires_at,
  r.created_at, r.updated_at`;

@Injectable()
export class PostgresRideRequestRepository implements IRideRequestRepository {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: Uuid): Promise<RideRequest | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM ride_requests r WHERE r.id = $1`,
      [id],
    );
    return row ? this.toRideRequest(row) : null;
  }

  async findAll(): Promise<RideRequest[]> {
    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM ride_requests r ORDER BY r.created_at DESC LIMIT 200`,
    );
    return rows.map((row) => this.toRideRequest(row));
  }

  async findOpenForRider(riderId: Uuid): Promise<RideRequest | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM ride_requests r
        WHERE r.rider_id = $1 AND r.status = 'searching' AND r.expires_at > now()
        ORDER BY r.created_at DESC LIMIT 1`,
      [riderId],
    );
    return row ? this.toRideRequest(row) : null;
  }

  async create(input: NewRideRequest): Promise<RideRequest> {
    const row = await this.db.queryOne<Row>(
      `WITH inserted AS (
         INSERT INTO ride_requests (
           rider_id, vehicle_type_id, city,
           pickup_address, pickup_location, drop_address, drop_location,
           estimated_distance_km, estimated_duration_minutes, estimated_fare, surge_multiplier,
           payment_method, promo_code_id, search_radius_metres, drivers_notified, dispatch_attempts, expires_at
         ) VALUES (
           $1, $2, $3, $4, ${pointParam(5, 6)}, $7, ${pointParam(8, 9)},
           $10, $11, $12, $13, $14, $15, $16, $17, $18, $19
         ) RETURNING *
       )
       SELECT ${COLUMNS} FROM inserted r`,
      [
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
        input.estimatedFare,
        input.surgeMultiplier,
        input.paymentMethod,
        input.promoCodeId ?? null,
        input.searchRadiusMetres,
        input.driversNotified,
        input.dispatchAttempts,
        input.expiresAt,
      ],
    );
    return this.toRideRequest(row as Row);
  }

  async setStatus(
    id: Uuid,
    status: RideRequestStatus,
    matchedTripId?: Uuid | null,
  ): Promise<RideRequest> {
    const row = await this.db.queryOne<Row>(
      `WITH updated AS (
         UPDATE ride_requests
            SET status = $2, matched_trip_id = COALESCE($3, matched_trip_id)
          WHERE id = $1 RETURNING *
       )
       SELECT ${COLUMNS} FROM updated r`,
      [id, status, matchedTripId ?? null],
    );
    if (!row) throw DomainError.notFound('Ride request', id);
    return this.toRideRequest(row);
  }

  async incrementDispatch(id: Uuid, driversNotified: number): Promise<RideRequest> {
    const row = await this.db.queryOne<Row>(
      `WITH updated AS (
         UPDATE ride_requests
            SET drivers_notified = $2, dispatch_attempts = dispatch_attempts + 1
          WHERE id = $1 RETURNING *
       )
       SELECT ${COLUMNS} FROM updated r`,
      [id, driversNotified],
    );
    if (!row) throw DomainError.notFound('Ride request', id);
    return this.toRideRequest(row);
  }

  private toRideRequest(row: Row): RideRequest {
    return {
      id: String(row.id),
      riderId: String(row.rider_id),
      vehicleTypeId: String(row.vehicle_type_id),
      city: String(row.city),
      pickupAddress: String(row.pickup_address),
      pickupLocation: requireGeoPoint(row, 'pickup'),
      dropAddress: String(row.drop_address),
      dropLocation: requireGeoPoint(row, 'drop'),
      estimatedDistanceKm: toNumber(row.estimated_distance_km),
      estimatedDurationMinutes: toInt(row.estimated_duration_minutes),
      estimatedFare: toMoney(row.estimated_fare),
      surgeMultiplier: toNumber(row.surge_multiplier, 1),
      paymentMethod: row.payment_method as RideRequest['paymentMethod'],
      promoCodeId: toText(row.promo_code_id),
      status: row.status as RideRequestStatus,
      searchRadiusMetres: toInt(row.search_radius_metres),
      driversNotified: toInt(row.drivers_notified),
      dispatchAttempts: toInt(row.dispatch_attempts),
      matchedTripId: toText(row.matched_trip_id),
      cancellationReason: toText(row.cancellation_reason),
      expiresAt: toIsoRequired(row.expires_at),
      createdAt: toIsoRequired(row.created_at),
      updatedAt: toIsoRequired(row.updated_at),
    };
  }
}
