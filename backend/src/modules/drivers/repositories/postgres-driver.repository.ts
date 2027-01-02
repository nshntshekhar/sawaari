import { HttpStatus, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import {
  AdminDriver,
  AdminDriverQuery,
  AdminDriverVehicle,
  AdminVerificationCounts,
  CreateDriverInput,
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  DriverVerificationStatus,
  GeoPoint,
  NearbyDriver,
  Paginated,
  UpdateDriverInput,
  Uuid,
  Vehicle,
  VehicleInput,
  VehicleType,
  buildDocuments,
  normaliseRegistrationNumber,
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
  suspension_reason, suspended_at,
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
  d.suspension_reason, d.suspended_at, d.suspended_by_admin_id,
  ${selectPoint('d.current_location', 'current')},
  d.current_bearing, d.location_updated_at, d.rating_average, d.rating_count, d.total_trips,
  d.total_earnings, d.acceptance_rate, d.cancellation_rate, d.upi_id, d.bank_account_name,
  d.bank_account_last4, d.bank_ifsc, d.onboarded_at, d.created_at, d.updated_at,
  u.full_name, u.phone, u.email::text AS email, u.profile_photo_url,
  va.full_name AS verified_by_admin_name,
  sa.full_name AS suspended_by_admin_name,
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
  LEFT JOIN admin_users va ON va.id = d.verified_by_admin_id
  LEFT JOIN admin_users sa ON sa.id = d.suspended_by_admin_id`;

/**
 * Build a `SET` clause from a partial input.
 *
 * `undefined` means "not sent, leave it alone"; `null` means "sent, clear
 * it". Without that distinction a PATCH that omits a field would wipe it,
 * which on a driver record means quietly deleting somebody's bank details.
 */
function assignments(fields: Record<string, unknown>): {
  fragments: string[];
  values: unknown[];
} {
  const fragments: string[] = [];
  const values: unknown[] = [];
  for (const [column, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    values.push(value);
    // $1 is always the id the caller passes first.
    fragments.push(`${column} = $${values.length + 1}`);
  }
  return { fragments, values };
}

const trimmed = (value: string | undefined): string | undefined =>
  value === undefined ? undefined : value.trim();

/** Present-and-null stays null; absent stays absent; a blank string clears. */
function nullableTrimmed<T extends object, K extends keyof T>(
  input: T,
  key: K,
): string | null | undefined {
  if (!(key in input)) return undefined;
  const value = input[key] as unknown;
  if (value === undefined) return undefined;
  if (value === null) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

function nullable<T extends object, K extends keyof T>(input: T, key: K): unknown {
  if (!(key in input)) return undefined;
  return input[key] ?? null;
}

/** One vehicle row, with the plate stored the way the schema's check reads it. */
async function insertVehicle(
  client: PoolClient,
  driverId: Uuid,
  input: VehicleInput,
): Promise<Uuid> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO vehicles (
       driver_id, vehicle_type_id, registration_number, make, model, colour,
       manufacture_year, rc_number, rc_expiry, insurance_policy_number,
       insurance_expiry, permit_number, permit_expiry, fitness_expiry, puc_expiry,
       status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'active')
     RETURNING id`,
    [
      driverId,
      input.vehicleTypeId,
      normaliseRegistrationNumber(input.registrationNumber),
      input.make?.trim() || null,
      input.model?.trim() || null,
      input.colour?.trim() || null,
      input.manufactureYear ?? null,
      input.rcNumber?.trim() || null,
      input.rcExpiry || null,
      input.insurancePolicyNumber?.trim() || null,
      input.insuranceExpiry || null,
      input.permitNumber?.trim() || null,
      input.permitExpiry || null,
      input.fitnessExpiry || null,
      input.pucExpiry || null,
    ],
  );
  return rows[0]?.id as Uuid;
}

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
      suspensionReason: toText(row.suspension_reason),
      suspendedAt: toIso(row.suspended_at),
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

        // The trips table, not drivers.availability. The column is a cache
        // the trip trigger maintains, and OPS-06 found it can lag — a driver
        // on a live ride reading 'online' walked straight through this.
        const live = await client.query(
          `SELECT 1 FROM trips
            WHERE driver_id = $1 AND status IN ('accepted', 'arrived', 'in_progress')
            LIMIT 1`,
          [id],
        );
        if (live.rows.length > 0 || current.availability === 'on_trip') {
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

  // -- OPS-06: creating, editing and suspending ------------------------------

  async createWithVehicle(input: CreateDriverInput, actor: AdminActor): Promise<AdminDriver> {
    const id = await this.db.transaction<Uuid>(
      async (client) => {
        // The person first. Sawaari has no signup, so this row is also the
        // only thing that will ever let this driver sign in.
        const user = await client.query<{ id: string }>(
          `INSERT INTO users (full_name, phone, email, city, home_address)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [
            input.fullName.trim(),
            input.phone.trim(),
            input.email?.trim() || null,
            input.city.trim(),
            input.addressLine?.trim() || null,
          ],
        );
        const userId = user.rows[0]?.id as string;

        const driver = await client.query<{ id: string }>(
          `INSERT INTO drivers (
             user_id, license_number, license_expiry, aadhaar_last4, date_of_birth,
             address_line, city, district, state, pincode,
             upi_id, bank_account_name, bank_account_last4, bank_ifsc,
             verification_status
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9,'Bihar'),$10,$11,$12,$13,$14,
                     'documents_submitted')
           RETURNING id`,
          [
            userId,
            input.licenseNumber.trim().toUpperCase(),
            input.licenseExpiry,
            input.aadhaarLast4 || null,
            input.dateOfBirth || null,
            input.addressLine?.trim() || null,
            input.city.trim(),
            input.district?.trim() || null,
            input.state?.trim() || null,
            input.pincode || null,
            input.upiId?.trim() || null,
            input.bankAccountName?.trim() || null,
            input.bankAccountLast4 || null,
            input.bankIfsc?.trim().toUpperCase() || null,
          ],
        );
        const driverId = driver.rows[0]?.id as string;

        const vehicleId = await insertVehicle(client, driverId, input.vehicle);

        // The vehicle is theirs and it is active, so fn_drivers_validate is
        // satisfied. Setting it now means the verification queue sees a
        // complete application rather than a driver with nothing to drive.
        await client.query(`UPDATE drivers SET active_vehicle_id = $2 WHERE id = $1`, [
          driverId,
          vehicleId,
        ]);

        return driverId;
      },
      { actorType: 'admin', actorId: actor.adminId },
    );

    return this.requireAdminDriver(id);
  }

  async updateForAdmin(
    id: Uuid,
    input: UpdateDriverInput,
    actor: AdminActor,
  ): Promise<AdminDriver> {
    await this.db.transaction(
      async (client) => {
        const { rows } = await client.query<{ user_id: string }>(
          `SELECT user_id FROM drivers WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [id],
        );
        const userId = rows[0]?.user_id;
        if (!userId) throw DomainError.notFound('Driver', id);

        // The name, phone and email live on users; everything else on drivers.
        // An operator editing "the driver" should not have to know that.
        const userSet = assignments({
          full_name: trimmed(input.fullName),
          phone: trimmed(input.phone),
          email: nullableTrimmed(input, 'email'),
          city: trimmed(input.city),
        });
        if (userSet.fragments.length > 0) {
          await client.query(
            `UPDATE users SET ${userSet.fragments.join(', ')} WHERE id = $1`,
            [userId, ...userSet.values],
          );
        }

        const driverSet = assignments({
          license_number: input.licenseNumber?.trim().toUpperCase(),
          license_expiry: input.licenseExpiry,
          aadhaar_last4: nullableTrimmed(input, 'aadhaarLast4'),
          aadhaar_verified: input.aadhaarVerified,
          date_of_birth: nullable(input, 'dateOfBirth'),
          address_line: nullableTrimmed(input, 'addressLine'),
          city: trimmed(input.city),
          district: nullableTrimmed(input, 'district'),
          state: trimmed(input.state),
          pincode: nullableTrimmed(input, 'pincode'),
          upi_id: nullableTrimmed(input, 'upiId'),
          bank_account_name: nullableTrimmed(input, 'bankAccountName'),
          bank_account_last4: nullableTrimmed(input, 'bankAccountLast4'),
          bank_ifsc: input.bankIfsc === undefined ? undefined : input.bankIfsc?.trim().toUpperCase() ?? null,
          active_vehicle_id: nullable(input, 'activeVehicleId'),
        });
        if (driverSet.fragments.length > 0) {
          await client.query(
            `UPDATE drivers SET ${driverSet.fragments.join(', ')} WHERE id = $1`,
            [id, ...driverSet.values],
          );
        }
      },
      { actorType: 'admin', actorId: actor.adminId },
    );

    return this.requireAdminDriver(id);
  }

  async suspend(id: Uuid, reason: string, actor: AdminActor): Promise<AdminDriver> {
    await this.db.transaction(
      async (client) => {
        // FOR UPDATE, so a driver who accepts a ride between the console
        // rendering and the operator clicking is caught here rather than
        // suspended out from under the rider.
        const { rows } = await client.query<{ verification_status: string }>(
          `SELECT verification_status::text AS verification_status
             FROM drivers WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [id],
        );
        const current = rows[0];
        if (!current) throw DomainError.notFound('Driver', id);
        if (current.verification_status === 'suspended') {
          throw new DomainError(
            'SAWAARI_DRIVER_INVALID_TRANSITION',
            'This driver is already suspended.',
            HttpStatus.CONFLICT,
          );
        }

        // Asked of the trips table, not of drivers.availability.
        // fn_drivers_validate asks the same question, and the two must not be
        // able to disagree — availability is a cache of this, maintained by a
        // trigger, and a cache is exactly the wrong thing to make a safety
        // decision from when somebody is sitting in the vehicle.
        const live = await client.query<{ trip_code: string }>(
          `SELECT trip_code FROM trips
            WHERE driver_id = $1 AND status IN ('accepted', 'arrived', 'in_progress')
            LIMIT 1`,
          [id],
        );
        const trip = live.rows[0];
        if (trip) {
          throw new DomainError(
            'SAWAARI_DRIVER_ON_TRIP',
            `This driver is on trip ${trip.trip_code}. End that ride before suspending them — ` +
              'a rider is in the vehicle.',
            HttpStatus.CONFLICT,
          );
        }

        await client.query(
          `UPDATE drivers
              SET verification_status   = 'suspended',
                  suspension_reason     = $2,
                  suspended_by_admin_id = $3,
                  suspended_at          = clock_timestamp()
            WHERE id = $1 AND deleted_at IS NULL`,
          [id, reason, actor.adminId],
        );
      },
      { actorType: 'admin', actorId: actor.adminId },
    );

    return this.requireAdminDriver(id);
  }

  async reinstate(id: Uuid, actor: AdminActor): Promise<AdminDriver> {
    await this.db.transaction(
      async (client) => {
        const { rows } = await client.query<{ verification_status: string }>(
          `SELECT verification_status::text AS verification_status
             FROM drivers WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [id],
        );
        const current = rows[0];
        if (!current) throw DomainError.notFound('Driver', id);
        if (current.verification_status !== 'suspended') {
          throw new DomainError(
            'SAWAARI_DRIVER_INVALID_TRANSITION',
            `This driver is ${current.verification_status}, not suspended.`,
            HttpStatus.CONFLICT,
          );
        }

        // The trigger clears the suspension reason; nothing here has to
        // remember to, which is the point of it living in the schema.
        await client.query(
          `UPDATE drivers
              SET verification_status = 'verified',
                  verified_at = COALESCE(verified_at, now()),
                  verified_by_admin_id = $2
            WHERE id = $1 AND deleted_at IS NULL`,
          [id, actor.adminId],
        );
      },
      { actorType: 'admin', actorId: actor.adminId },
    );

    return this.requireAdminDriver(id);
  }

  async addVehicle(driverId: Uuid, input: VehicleInput, actor: AdminActor): Promise<AdminDriver> {
    await this.db.transaction(
      async (client) => {
        await this.requireDriverRow(client, driverId);
        await insertVehicle(client, driverId, input);
      },
      { actorType: 'admin', actorId: actor.adminId },
    );
    return this.requireAdminDriver(driverId);
  }

  async updateVehicle(
    driverId: Uuid,
    vehicleId: Uuid,
    input: Partial<VehicleInput>,
    actor: AdminActor,
  ): Promise<AdminDriver> {
    await this.db.transaction(
      async (client) => {
        await this.requireVehicleRow(client, driverId, vehicleId);

        const set = assignments({
          vehicle_type_id: input.vehicleTypeId,
          registration_number:
            input.registrationNumber === undefined
              ? undefined
              : normaliseRegistrationNumber(input.registrationNumber),
          make: nullableTrimmed(input, 'make'),
          model: nullableTrimmed(input, 'model'),
          colour: nullableTrimmed(input, 'colour'),
          manufacture_year: nullable(input, 'manufactureYear'),
          rc_number: nullableTrimmed(input, 'rcNumber'),
          rc_expiry: nullable(input, 'rcExpiry'),
          insurance_policy_number: nullableTrimmed(input, 'insurancePolicyNumber'),
          insurance_expiry: nullable(input, 'insuranceExpiry'),
          permit_number: nullableTrimmed(input, 'permitNumber'),
          permit_expiry: nullable(input, 'permitExpiry'),
          fitness_expiry: nullable(input, 'fitnessExpiry'),
          puc_expiry: nullable(input, 'pucExpiry'),
        });
        if (set.fragments.length === 0) return;

        await client.query(
          `UPDATE vehicles SET ${set.fragments.join(', ')} WHERE id = $1`,
          [vehicleId, ...set.values],
        );
      },
      { actorType: 'admin', actorId: actor.adminId },
    );
    return this.requireAdminDriver(driverId);
  }

  async retireVehicle(driverId: Uuid, vehicleId: Uuid, actor: AdminActor): Promise<AdminDriver> {
    await this.db.transaction(
      async (client) => {
        await this.requireVehicleRow(client, driverId, vehicleId);
        // fn_vehicles_validate refuses this while it is the driver's active
        // vehicle, which is the rule we want: choose another one first.
        await client.query(`UPDATE vehicles SET status = 'inactive' WHERE id = $1`, [vehicleId]);
      },
      { actorType: 'admin', actorId: actor.adminId },
    );
    return this.requireAdminDriver(driverId);
  }

  private async requireAdminDriver(id: Uuid): Promise<AdminDriver> {
    const driver = await this.findOneForAdmin(id);
    if (!driver) throw DomainError.notFound('Driver', id);
    return driver;
  }

  private async requireDriverRow(client: PoolClient, driverId: Uuid): Promise<void> {
    const { rows } = await client.query(
      `SELECT 1 FROM drivers WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [driverId],
    );
    if (rows.length === 0) throw DomainError.notFound('Driver', driverId);
  }

  private async requireVehicleRow(
    client: PoolClient,
    driverId: Uuid,
    vehicleId: Uuid,
  ): Promise<void> {
    const { rows } = await client.query(
      `SELECT 1 FROM vehicles
        WHERE id = $1 AND driver_id = $2 AND deleted_at IS NULL
          FOR UPDATE`,
      [vehicleId, driverId],
    );
    // Not found rather than forbidden: from the console this id came from
    // this driver's own record, so a miss means it is gone, not that the
    // operator is reaching for somebody else's vehicle.
    if (rows.length === 0) throw DomainError.notFound('Vehicle', vehicleId);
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
      vehicleTypeId: vehicle.vehicleTypeId,
      vehicleTypeName:
        vehicleTypes.find((type) => type.id === vehicle.vehicleTypeId)?.name ?? 'Unknown',
      status: vehicle.status,
      isActive: vehicle.id === driver.activeVehicleId,
      rcNumber: vehicle.rcNumber,
      rcExpiry: vehicle.rcExpiry,
      insurancePolicyNumber: vehicle.insurancePolicyNumber,
      insuranceExpiry: vehicle.insuranceExpiry,
      permitNumber: vehicle.permitNumber,
      permitExpiry: vehicle.permitExpiry,
      fitnessExpiry: vehicle.fitnessExpiry,
      pucExpiry: vehicle.pucExpiry,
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

      suspensionReason: toText(row.suspension_reason),
      suspendedAt: toIso(row.suspended_at),
      suspendedByAdminId: toText(row.suspended_by_admin_id),
      suspendedByAdminName: toText(row.suspended_by_admin_name),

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
