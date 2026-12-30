import { Injectable } from '@nestjs/common';
import {
  AdminDriver,
  AdminDriverQuery,
  AdminDriverVehicle,
  AdminVerificationCounts,
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  DriverVerificationStatus,
  GeoPoint,
  NearbyDriver,
  Paginated,
  Uuid,
  buildDocuments,
  Vehicle,
  VehicleType,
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
import { AdminActor, IDriverRepository } from '../../../common/interfaces';

type Row = Record<string, unknown>;

const COLUMNS = `
  id, user_id, license_number, license_expiry, aadhaar_last4, aadhaar_verified, date_of_birth,
  address_line, city, district, state, pincode, verification_status, verified_at, rejection_reason,
  availability, active_vehicle_id, ${selectPoint('current_location', 'current')},
  current_bearing, location_updated_at, rating_average, rating_count, total_trips, total_earnings,
  acceptance_rate, cancellation_rate, upi_id, bank_account_name, bank_account_last4, bank_ifsc,
  onboarded_at, created_at, updated_at`;

/**
 * The console's view of a driver: the driver row, their user row, whoever last
 * decided their verification, and every vehicle they hold — built as jsonb
 * with the same camelCase keys the Vehicle and VehicleType types use, so it
 * maps straight across without a second round trip per driver.
 */
const ADMIN_COLUMNS = `
  d.id, d.user_id, d.license_number, d.license_expiry, d.license_photo_url,
  d.aadhaar_last4, d.aadhaar_verified, d.date_of_birth, d.address_line, d.city, d.district,
  d.state, d.pincode, d.verification_status, d.verified_at, d.verified_by_admin_id,
  d.rejection_reason, d.availability, d.active_vehicle_id,
  ${selectPoint('d.current_location', 'current')},
  d.current_bearing, d.location_updated_at, d.rating_average, d.rating_count, d.total_trips,
  d.total_earnings, d.acceptance_rate, d.cancellation_rate, d.upi_id, d.bank_account_name,
  d.bank_account_last4, d.bank_ifsc, d.onboarded_at, d.created_at, d.updated_at,
  u.full_name, u.phone, u.email::text AS email, u.profile_photo_url,
  va.full_name AS verified_by_admin_name,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', v.id, 'driverId', v.driver_id, 'vehicleTypeId', v.vehicle_type_id,
             'registrationNumber', v.registration_number, 'make', v.make, 'model', v.model,
             'colour', v.colour, 'manufactureYear', v.manufacture_year, 'status', v.status,
             'rcNumber', v.rc_number, 'rcExpiry', v.rc_expiry,
             'insurancePolicyNumber', v.insurance_policy_number,
             'insuranceExpiry', v.insurance_expiry,
             'permitNumber', v.permit_number, 'permitExpiry', v.permit_expiry,
             'fitnessExpiry', v.fitness_expiry, 'pucExpiry', v.puc_expiry,
             'createdAt', v.created_at, 'updatedAt', v.updated_at)
             ORDER BY v.created_at)
      FROM vehicles v
     WHERE v.driver_id = d.id AND v.deleted_at IS NULL), '[]'::jsonb) AS vehicles,
  COALESCE((
    SELECT jsonb_agg(DISTINCT jsonb_build_object('id', vt.id, 'name', vt.name, 'code', vt.code))
      FROM vehicles v2
      JOIN vehicle_types vt ON vt.id = v2.vehicle_type_id
     WHERE v2.driver_id = d.id AND v2.deleted_at IS NULL), '[]'::jsonb) AS vehicle_types`;

const ADMIN_JOINS = `
       FROM drivers d
       JOIN users u ON u.id = d.user_id
  LEFT JOIN admin_users va ON va.id = d.verified_by_admin_id`;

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

  // -- the operations console ------------------------------------------------

  async findManyForAdmin(query: AdminDriverQuery): Promise<Paginated<AdminDriver>> {
    const page = Math.max(query.page ?? 1, 1);
    const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), 200);
    const statuses = query.status
      ? Array.isArray(query.status)
        ? query.status
        : [query.status]
      : null;
    const search = query.search?.trim() ? `%${query.search.trim()}%` : null;

    const params = [
      statuses,
      query.cities && query.cities.length > 0 ? query.cities : null,
      search,
      pageSize,
      (page - 1) * pageSize,
    ];

    const where = `
      WHERE d.deleted_at IS NULL
        AND ($1::text[] IS NULL OR d.verification_status::text = ANY($1))
        AND ($2::text[] IS NULL OR d.city = ANY($2))
        AND ($3::text IS NULL OR u.full_name ILIKE $3 OR u.phone ILIKE $3
             OR d.license_number ILIKE $3
             OR EXISTS (SELECT 1 FROM vehicles sv
                         WHERE sv.driver_id = d.id AND sv.deleted_at IS NULL
                           AND sv.registration_number ILIKE $3))`;

    const rows = await this.db.query<Row>(
      `SELECT ${ADMIN_COLUMNS} ${ADMIN_JOINS} ${where}
        ORDER BY d.created_at
        LIMIT $4 OFFSET $5`,
      params,
    );
    const countRow = await this.db.queryOne<Row>(
      `SELECT count(*)::int AS total ${ADMIN_JOINS} ${where}`,
      params.slice(0, 3),
    );

    const total = toInt(countRow?.total);
    return {
      items: rows.map((row) => this.toAdminDriver(row)),
      page,
      pageSize,
      total,
      totalPages: Math.max(Math.ceil(total / pageSize), 1),
    };
  }

  async findOneForAdmin(id: Uuid): Promise<AdminDriver | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${ADMIN_COLUMNS} ${ADMIN_JOINS} WHERE d.id = $1 AND d.deleted_at IS NULL`,
      [id],
    );
    return row ? this.toAdminDriver(row) : null;
  }

  async countByVerificationStatus(cities?: string[]): Promise<AdminVerificationCounts> {
    const rows = await this.db.query<Row>(
      `SELECT verification_status::text AS status, count(*)::int AS n
         FROM drivers
        WHERE deleted_at IS NULL
          AND ($1::text[] IS NULL OR city = ANY($1))
        GROUP BY verification_status`,
      [cities && cities.length > 0 ? cities : null],
    );

    const byStatus = new Map(rows.map((row) => [String(row.status), toInt(row.n)]));
    const count = (status: DriverVerificationStatus): number => byStatus.get(status) ?? 0;

    const pending = count('pending');
    const documentsSubmitted = count('documents_submitted');
    return {
      pending,
      documentsSubmitted,
      verified: count('verified'),
      rejected: count('rejected'),
      suspended: count('suspended'),
      awaitingReview: pending + documentsSubmitted,
    };
  }

  async approve(id: Uuid, actor: AdminActor): Promise<AdminDriver> {
    await this.decide(
      id,
      actor,
      `UPDATE drivers
          SET verification_status = 'verified',
              verified_at = now(),
              verified_by_admin_id = $2,
              rejection_reason = NULL,
              onboarded_at = COALESCE(onboarded_at, now())
        WHERE id = $1 AND deleted_at IS NULL`,
    );
    const driver = await this.findOneForAdmin(id);
    if (!driver) throw DomainError.notFound('Driver', id);
    return driver;
  }

  async reject(id: Uuid, reason: string, actor: AdminActor): Promise<AdminDriver> {
    await this.decide(
      id,
      actor,
      `UPDATE drivers
          SET verification_status = 'rejected',
              verified_at = NULL,
              verified_by_admin_id = $2,
              rejection_reason = $3,
              availability = 'offline'
        WHERE id = $1 AND deleted_at IS NULL`,
      reason,
    );
    const driver = await this.findOneForAdmin(id);
    if (!driver) throw DomainError.notFound('Driver', id);
    return driver;
  }

  /**
   * The write half of a verification decision.
   *
   * In a transaction, with app.actor_type and app.actor_id set, so the audit
   * trigger records which operator changed the row rather than attributing it
   * to the system. The pre-checks are re-read inside the transaction: a
   * driver who accepted a trip between the console rendering and the operator
   * clicking must not be re-decided underneath the rider.
   */
  private async decide(
    id: Uuid,
    actor: AdminActor,
    sql: string,
    reason?: string,
  ): Promise<void> {
    await this.db.transaction(
      async (client) => {
        const { rows } = await client.query<Row>(
          `SELECT availability::text AS availability,
                  verification_status::text AS verification_status
             FROM drivers
            WHERE id = $1 AND deleted_at IS NULL
              FOR UPDATE`,
          [id],
        );
        const current = rows[0];
        if (!current) throw DomainError.notFound('Driver', id);

        if (current.availability === 'on_trip') {
          throw DomainError.forbidden(
            'This driver is on a trip. Wait for it to finish before changing their verification.',
          );
        }
        if (current.verification_status === 'suspended') {
          throw DomainError.forbidden(
            'This driver is suspended. Lift the suspension before verifying them.',
          );
        }

        const params = reason === undefined ? [id, actor.adminId] : [id, actor.adminId, reason];
        const result = await client.query(sql, params);
        if (result.rowCount === 0) throw DomainError.notFound('Driver', id);
      },
      { actorType: 'admin', actorId: actor.adminId },
    );
  }

  private toAdminDriver(row: Row): AdminDriver {
    const vehicles = (row.vehicles ?? []) as Vehicle[];
    const vehicleTypes = (row.vehicle_types ?? []) as VehicleType[];
    const driver = this.toDriver(row);
    const documents = buildDocuments(driver, vehicles, vehicleTypes);

    const adminVehicles: AdminDriverVehicle[] = vehicles.map((vehicle) => ({
      id: vehicle.id,
      registrationNumber: vehicle.registrationNumber,
      make: vehicle.make,
      model: vehicle.model,
      colour: vehicle.colour,
      manufactureYear: vehicle.manufactureYear,
      vehicleTypeName:
        vehicleTypes.find((type) => type.id === vehicle.vehicleTypeId)?.name ?? 'Unknown',
      status: vehicle.status,
      isActive: vehicle.id === driver.activeVehicleId,
    }));

    return {
      id: driver.id,
      userId: driver.userId,
      fullName: String(row.full_name),
      phone: String(row.phone),
      email: toText(row.email),
      profilePhotoUrl: toText(row.profile_photo_url),
      city: driver.city,
      district: driver.district,
      state: driver.state,
      pincode: driver.pincode,
      addressLine: driver.addressLine,
      dateOfBirth: driver.dateOfBirth,

      verificationStatus: driver.verificationStatus,
      verifiedAt: driver.verifiedAt,
      verifiedByAdminId: toText(row.verified_by_admin_id),
      verifiedByAdminName: toText(row.verified_by_admin_name),
      rejectionReason: driver.rejectionReason,
      availability: driver.availability,

      licenseNumber: driver.licenseNumber,
      licenseExpiry: driver.licenseExpiry,
      licensePhotoUrl: toText(row.license_photo_url),
      aadhaarLast4: driver.aadhaarLast4,
      aadhaarVerified: driver.aadhaarVerified,

      upiId: driver.upiId,
      bankAccountLast4: driver.bankAccountLast4,

      ratingAverage: driver.ratingAverage,
      totalTrips: driver.totalTrips,
      createdAt: driver.createdAt,
      onboardedAt: driver.onboardedAt,

      vehicles: adminVehicles,
      documents,
      hasBlockingDocumentIssue: documents.some(
        (document) => document.status === 'expired' || document.status === 'missing',
      ),
    };
  }
}
