import { Injectable } from '@nestjs/common';
import {
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  GeoPoint,
  NearbyDriver,
  Uuid,
} from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import {
  pointParam,
  selectPoint,
  toBool,
  toGeoPoint,
  toInt,
  toIso,
  toIsoDate,
  toIsoRequired,
  toMoney,
  toNumber,
  toText,
} from '../../../database/row-mappers';
import { DomainError } from '../../../common/errors/domain.error';
import { IDriverRepository } from '../../../common/interfaces';

type Row = Record<string, unknown>;

const COLUMNS = `
  id, user_id, license_number, license_expiry, aadhaar_last4, aadhaar_verified, date_of_birth,
  address_line, city, district, state, pincode, verification_status, verified_at, rejection_reason,
  availability, active_vehicle_id, ${selectPoint('current_location', 'current')},
  current_bearing, location_updated_at, rating_average, rating_count, total_trips, total_earnings,
  acceptance_rate, cancellation_rate, upi_id, bank_account_name, bank_account_last4, bank_ifsc,
  onboarded_at, created_at, updated_at`;

@Injectable()
export class PostgresDriverRepository implements IDriverRepository {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: Uuid): Promise<Driver | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM drivers WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    return row ? this.toDriver(row) : null;
  }

  async findAll(): Promise<Driver[]> {
    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM drivers WHERE deleted_at IS NULL ORDER BY created_at`,
    );
    return rows.map((row) => this.toDriver(row));
  }

  async findByUserId(userId: Uuid): Promise<Driver | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM drivers WHERE user_id = $1 AND deleted_at IS NULL`,
      [userId],
    );
    return row ? this.toDriver(row) : null;
  }

  async findProfile(driverId: Uuid): Promise<DriverProfile | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT d.id, d.user_id, u.full_name, u.phone, u.profile_photo_url,
              d.rating_average, d.total_trips,
              CASE WHEN v.id IS NULL THEN NULL
                   ELSE to_jsonb(v.*) || jsonb_build_object('vehicle_type', to_jsonb(vt.*))
              END AS vehicle
         FROM drivers d
         JOIN users u ON u.id = d.user_id
    LEFT JOIN vehicles v ON v.id = d.active_vehicle_id
    LEFT JOIN vehicle_types vt ON vt.id = v.vehicle_type_id
        WHERE d.id = $1 AND d.deleted_at IS NULL`,
      [driverId],
    );
    if (!row) return null;

    const vehicleRow = row.vehicle as Row | null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      fullName: String(row.full_name),
      phone: String(row.phone),
      profilePhotoUrl: toText(row.profile_photo_url),
      ratingAverage: toNumber(row.rating_average, 5),
      totalTrips: toInt(row.total_trips),
      vehicle: vehicleRow ? this.toVehicleWithType(vehicleRow) : null,
    };
  }

  async setAvailability(driverId: Uuid, availability: DriverAvailability): Promise<Driver> {
    const row = await this.db.queryOne<Row>(
      `UPDATE drivers SET availability = $2 WHERE id = $1 AND deleted_at IS NULL RETURNING ${COLUMNS}`,
      [driverId, availability],
    );
    if (!row) throw DomainError.notFound('Driver', driverId);
    return this.toDriver(row);
  }

  async updateLocation(update: DriverLocationUpdate): Promise<Driver> {
    const row = await this.db.queryOne<Row>(
      `UPDATE drivers
          SET current_location = ${pointParam(2, 3)},
              current_bearing = COALESCE($4, current_bearing),
              location_updated_at = COALESCE($5::timestamptz, now())
        WHERE id = $1 AND deleted_at IS NULL
        RETURNING ${COLUMNS}`,
      [
        update.driverId,
        update.location.longitude,
        update.location.latitude,
        update.bearing ?? null,
        update.recordedAt ?? null,
      ],
    );
    if (!row) throw DomainError.notFound('Driver', update.driverId);
    return this.toDriver(row);
  }

  /** Straight through to fn_nearby_drivers, so dispatch never drifts from SQL. */
  async findNearby(
    location: GeoPoint,
    vehicleTypeId: Uuid,
    radiusMetres: number,
    limit: number,
  ): Promise<NearbyDriver[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM fn_nearby_drivers(${pointParam(1, 2)}, $3, $4, $5)`,
      [location.longitude, location.latitude, vehicleTypeId, radiusMetres, limit],
    );
    return rows.map((row) => ({
      driverId: String(row.driver_id),
      vehicleId: String(row.vehicle_id),
      fullName: String(row.full_name),
      ratingAverage: toNumber(row.rating_average, 5),
      distanceMetres: toNumber(row.distance_metres),
    }));
  }

  private toDriver(row: Row): Driver {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      licenseNumber: String(row.license_number),
      licenseExpiry: toIsoDate(row.license_expiry) as string,
      aadhaarLast4: toText(row.aadhaar_last4),
      aadhaarVerified: toBool(row.aadhaar_verified),
      dateOfBirth: toIsoDate(row.date_of_birth),
      addressLine: toText(row.address_line),
      city: String(row.city),
      district: toText(row.district),
      state: String(row.state),
      pincode: toText(row.pincode),
      verificationStatus: row.verification_status as Driver['verificationStatus'],
      verifiedAt: toIso(row.verified_at),
      rejectionReason: toText(row.rejection_reason),
      availability: row.availability as Driver['availability'],
      activeVehicleId: toText(row.active_vehicle_id),
      currentLocation: toGeoPoint(row, 'current'),
      currentBearing: row.current_bearing === null ? null : toNumber(row.current_bearing),
      locationUpdatedAt: toIso(row.location_updated_at),
      ratingAverage: toNumber(row.rating_average, 5),
      ratingCount: toInt(row.rating_count),
      totalTrips: toInt(row.total_trips),
      totalEarnings: toMoney(row.total_earnings),
      acceptanceRate: toNumber(row.acceptance_rate, 100),
      cancellationRate: toNumber(row.cancellation_rate),
      upiId: toText(row.upi_id),
      bankAccountName: toText(row.bank_account_name),
      bankAccountLast4: toText(row.bank_account_last4),
      bankIfsc: toText(row.bank_ifsc),
      onboardedAt: toIso(row.onboarded_at),
      createdAt: toIsoRequired(row.created_at),
      updatedAt: toIsoRequired(row.updated_at),
    };
  }

  private toVehicleWithType(row: Row): DriverProfile['vehicle'] {
    const type = row.vehicle_type as Row;
    return {
      id: String(row.id),
      driverId: String(row.driver_id),
      vehicleTypeId: String(row.vehicle_type_id),
      registrationNumber: String(row.registration_number),
      make: toText(row.make),
      model: toText(row.model),
      colour: toText(row.colour),
      manufactureYear: row.manufacture_year === null ? null : toInt(row.manufacture_year),
      rcNumber: toText(row.rc_number),
      rcExpiry: toIsoDate(row.rc_expiry),
      insurancePolicyNumber: toText(row.insurance_policy_number),
      insuranceExpiry: toIsoDate(row.insurance_expiry),
      permitNumber: toText(row.permit_number),
      permitExpiry: toIsoDate(row.permit_expiry),
      fitnessExpiry: toIsoDate(row.fitness_expiry),
      pucExpiry: toIsoDate(row.puc_expiry),
      status: row.status as 'active',
      createdAt: toIsoRequired(row.created_at),
      updatedAt: toIsoRequired(row.updated_at),
      vehicleType: {
        id: String(type.id),
        code: type.code as 'auto',
        name: String(type.name),
        tagline: toText(type.tagline),
        description: toText(type.description),
        iconKey: String(type.icon_key),
        seatCapacity: toInt(type.seat_capacity),
        displayOrder: toInt(type.display_order),
        isActive: toBool(type.is_active),
      },
    };
  }
}
