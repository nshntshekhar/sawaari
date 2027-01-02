/**
 * Regenerates backend/src/fixtures/*.json from a database loaded with
 * database/schema.sql + reference_data.sql + demo_data.sql.
 *
 * The fixtures are not hand-written on purpose: money in them is whatever the
 * schema's own triggers computed, so the mock data source can never drift away
 * from what the real one would return.
 */
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

// Connects with the standard PG* environment variables, or DATABASE_URL.
//   DATABASE_URL=postgres://sawaari@localhost:5432/sawaari node tools/generate-fixtures.js
const pool = new Pool(
  process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {},
);
// The same JSON backs the API's mock repositories and the app's mock services,
// written to both so they can never drift apart.
const OUT_DIRS = [
  path.join(__dirname, '..', 'src', 'fixtures'),
  path.join(__dirname, '..', '..', 'mobile', 'src', 'services', 'mock', 'fixtures'),
];

const P = (col, alias) => `ST_X(${col}::geometry) AS "${alias}Lon", ST_Y(${col}::geometry) AS "${alias}Lat"`;

const num = (v) => (v === null || v === undefined ? null : Number(v));
const geo = (row, base) => {
  const lon = row[base + 'Lon'], lat = row[base + 'Lat'];
  delete row[base + 'Lon']; delete row[base + 'Lat'];
  return lon === null || lon === undefined ? null : { longitude: Number(lon), latitude: Number(lat) };
};
const iso = (v) => (v instanceof Date ? v.toISOString() : v);
const date = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);

const numericFields = new Set([
  'ratingAverage','totalEarnings','acceptanceRate','cancellationRate','baseFare','baseDistanceKm','perKmRate',
  'perMinuteRate','minimumFare','waitingChargePerMinute','nightSurchargePercent','platformFee','cancellationFee',
  'commissionPercent','minCommission','maxCommission','gstPercent','discountValue','maxDiscountAmount','minFareAmount',
  'multiplier','estimatedDistanceKm','estimatedFare','surgeMultiplier','distanceKm','distanceFare','timeFare',
  'waitingCharge','nightSurcharge','surgeAmount','discountAmount','totalFare','commissionAmount','gstOnCommission',
  'driverEarning','balance','amount','balanceBefore','balanceAfter','tipAmount','refundAmount','currentBearing',
  'speedKmph','accuracyM','bearing','distanceMetres',
]);
const intFields = new Set([
  'ratingCount','totalTrips','seatCapacity','displayOrder','manufactureYear','freeWaitingMinutes',
  'cancellationGraceSeconds','usageLimitTotal','usageLimitPerUser','timesUsed','estimatedDurationMinutes',
  'durationMinutes','waitingMinutes','searchRadiusMetres','driversNotified','dispatchAttempts','dayOfWeek','score','id','wave',
]);
const dateOnly = new Set(['licenseExpiry','dateOfBirth','rcExpiry','insuranceExpiry','permitExpiry','fitnessExpiry','pucExpiry']);

function clean(row, points = []) {
  const out = {};
  for (const p of points) out[p.field] = geo(row, p.base);
  for (const [k, v] of Object.entries(row)) {
    if (k.endsWith('Lon') || k.endsWith('Lat')) continue;
    if (numericFields.has(k)) out[k] = num(v);
    else if (intFields.has(k) && k !== 'id') out[k] = v === null ? null : Number(v);
    else if (dateOnly.has(k)) out[k] = date(v);
    else if (v instanceof Date) out[k] = iso(v);
    else out[k] = v;
  }
  return out;
}

/**
 * Console operators are not the app's business: the rider and driver apps
 * never read admin_users, so that file goes to the API only. Everything else
 * is written to both so the two mock data sources cannot drift apart.
 */
const BACKEND_ONLY = new Set(['admin-users.json']);

const write = (name, rows) => {
  const json = JSON.stringify(rows, null, 2) + '\n';
  const dirs = BACKEND_ONLY.has(name) ? OUT_DIRS.slice(0, 1) : OUT_DIRS;
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), json);
  }
  console.log(`${name}: ${rows.length}`);
};

(async () => {
  const q = (sql) => pool.query(sql).then((r) => r.rows);

  // password_hash is deliberately not exported. The mock console login
  // compares against the single demo password the seed uses; see
  // modules/admin/repositories/mock-admin.repository.ts.
  write('admin-users.json', (await q(`
    SELECT id, full_name AS "fullName", email::text AS email, phone, role,
           city_scope AS "cityScope", is_active AS "isActive",
           last_login_at AS "lastLoginAt", created_at AS "createdAt"
    FROM admin_users ORDER BY created_at, email`)).map((r) => clean(r)));

  write('vehicle-types.json', (await q(`
    SELECT id, code, name, tagline, description, icon_key AS "iconKey", seat_capacity AS "seatCapacity",
           display_order AS "displayOrder", is_active AS "isActive"
    FROM vehicle_types ORDER BY display_order`)).map((r) => clean(r)));

  write('users.json', (await q(`
    SELECT id, full_name AS "fullName", phone, email, profile_photo_url AS "profilePhotoUrl",
           preferred_language AS "preferredLanguage", city, home_address AS "homeAddress",
           ${P('home_location', 'home')}, work_address AS "workAddress", ${P('work_location', 'work')},
           default_payment_method AS "defaultPaymentMethod", referral_code AS "referralCode",
           referred_by_user_id AS "referredByUserId", rating_average AS "ratingAverage",
           rating_count AS "ratingCount", total_trips AS "totalTrips", status,
           phone_verified_at AS "phoneVerifiedAt", email_verified_at AS "emailVerifiedAt",
           last_active_at AS "lastActiveAt", created_at AS "createdAt", updated_at AS "updatedAt"
    FROM users WHERE deleted_at IS NULL ORDER BY created_at`))
    .map((r) => clean(r, [{ base: 'home', field: 'homeLocation' }, { base: 'work', field: 'workLocation' }])));

  write('drivers.json', (await q(`
    SELECT id, user_id AS "userId", license_number AS "licenseNumber", license_expiry AS "licenseExpiry",
           aadhaar_last4 AS "aadhaarLast4", aadhaar_verified AS "aadhaarVerified", date_of_birth AS "dateOfBirth",
           address_line AS "addressLine", city, district, state, pincode,
           verification_status AS "verificationStatus", verified_at AS "verifiedAt",
           rejection_reason AS "rejectionReason",
           suspension_reason AS "suspensionReason", suspended_at AS "suspendedAt",
           availability, active_vehicle_id AS "activeVehicleId",
           ${P('current_location', 'current')}, current_bearing AS "currentBearing",
           location_updated_at AS "locationUpdatedAt", rating_average AS "ratingAverage",
           rating_count AS "ratingCount", total_trips AS "totalTrips", total_earnings AS "totalEarnings",
           acceptance_rate AS "acceptanceRate", cancellation_rate AS "cancellationRate", upi_id AS "upiId",
           bank_account_name AS "bankAccountName", bank_account_last4 AS "bankAccountLast4", bank_ifsc AS "bankIfsc",
           onboarded_at AS "onboardedAt", created_at AS "createdAt", updated_at AS "updatedAt"
    FROM drivers WHERE deleted_at IS NULL ORDER BY created_at`))
    .map((r) => clean(r, [{ base: 'current', field: 'currentLocation' }])));

  write('vehicles.json', (await q(`
    SELECT id, driver_id AS "driverId", vehicle_type_id AS "vehicleTypeId",
           registration_number AS "registrationNumber", make, model, colour,
           manufacture_year AS "manufactureYear", rc_number AS "rcNumber", rc_expiry AS "rcExpiry",
           insurance_policy_number AS "insurancePolicyNumber", insurance_expiry AS "insuranceExpiry",
           permit_number AS "permitNumber", permit_expiry AS "permitExpiry", fitness_expiry AS "fitnessExpiry",
           puc_expiry AS "pucExpiry", status, created_at AS "createdAt", updated_at AS "updatedAt"
    FROM vehicles WHERE deleted_at IS NULL ORDER BY created_at`)).map((r) => clean(r)));

  write('fare-rules.json', (await q(`
    SELECT id, city, vehicle_type_id AS "vehicleTypeId", base_fare AS "baseFare",
           base_distance_km AS "baseDistanceKm", per_km_rate AS "perKmRate", per_minute_rate AS "perMinuteRate",
           minimum_fare AS "minimumFare", waiting_charge_per_minute AS "waitingChargePerMinute",
           free_waiting_minutes AS "freeWaitingMinutes", night_surcharge_percent AS "nightSurchargePercent",
           to_char(night_start_time, 'HH24:MI') AS "nightStartTime", to_char(night_end_time, 'HH24:MI') AS "nightEndTime",
           platform_fee AS "platformFee", cancellation_fee AS "cancellationFee",
           cancellation_grace_seconds AS "cancellationGraceSeconds", currency,
           effective_from AS "effectiveFrom", effective_to AS "effectiveTo", is_active AS "isActive"
    FROM fare_rules ORDER BY city, vehicle_type_id`)).map((r) => clean(r)));

  write('commission-settings.json', (await q(`
    SELECT id, city, vehicle_type_id AS "vehicleTypeId", commission_percent AS "commissionPercent",
           min_commission AS "minCommission", max_commission AS "maxCommission", gst_percent AS "gstPercent",
           effective_from AS "effectiveFrom", effective_to AS "effectiveTo", is_active AS "isActive"
    FROM commission_settings ORDER BY created_at`)).map((r) => clean(r)));

  write('surge-pricing.json', (await q(`
    SELECT id, city, vehicle_type_id AS "vehicleTypeId", zone_name AS "zoneName", multiplier,
           day_of_week AS "dayOfWeek", to_char(start_time, 'HH24:MI') AS "startTime",
           to_char(end_time, 'HH24:MI') AS "endTime", reason, starts_at AS "startsAt", ends_at AS "endsAt",
           is_active AS "isActive"
    FROM surge_pricing ORDER BY created_at`)).map((r) => clean(r)));

  write('promo-codes.json', (await q(`
    SELECT id, code::text AS code, title, description, discount_type AS "discountType",
           discount_value AS "discountValue", max_discount_amount AS "maxDiscountAmount",
           min_fare_amount AS "minFareAmount", applicable_cities AS "applicableCities",
           applicable_vehicle_type_ids AS "applicableVehicleTypeIds", first_ride_only AS "firstRideOnly",
           usage_limit_total AS "usageLimitTotal", usage_limit_per_user AS "usageLimitPerUser",
           times_used AS "timesUsed", valid_from AS "validFrom", valid_to AS "validTo", is_active AS "isActive"
    FROM promo_codes ORDER BY created_at`)).map((r) => clean(r)));

  write('trips.json', (await q(`
    SELECT id, trip_code AS "tripCode", ride_request_id AS "rideRequestId", rider_id AS "riderId",
           driver_id AS "driverId", vehicle_id AS "vehicleId", vehicle_type_id AS "vehicleTypeId", city,
           pickup_address AS "pickupAddress", ${P('pickup_location', 'pickup')},
           drop_address AS "dropAddress", ${P('drop_location', 'drop')},
           actual_drop_address AS "actualDropAddress", ${P('actual_drop_location', 'actualDrop')},
           status, otp, otp_verified_at AS "otpVerifiedAt", requested_at AS "requestedAt",
           accepted_at AS "acceptedAt", arrived_at AS "arrivedAt", started_at AS "startedAt",
           completed_at AS "completedAt", cancelled_at AS "cancelledAt", cancelled_by_type AS "cancelledByType",
           cancelled_by_id AS "cancelledById", cancellation_reason AS "cancellationReason",
           estimated_distance_km AS "estimatedDistanceKm", estimated_duration_minutes AS "estimatedDurationMinutes",
           distance_km AS "distanceKm", duration_minutes AS "durationMinutes", waiting_minutes AS "waitingMinutes",
           fare_rule_id AS "fareRuleId", surge_multiplier AS "surgeMultiplier", base_fare AS "baseFare",
           distance_fare AS "distanceFare", time_fare AS "timeFare", waiting_charge AS "waitingCharge",
           night_surcharge AS "nightSurcharge", surge_amount AS "surgeAmount", platform_fee AS "platformFee",
           promo_code_id AS "promoCodeId", discount_amount AS "discountAmount", total_fare AS "totalFare",
           commission_percent AS "commissionPercent", commission_amount AS "commissionAmount",
           gst_on_commission AS "gstOnCommission", driver_earning AS "driverEarning",
           payment_method AS "paymentMethod", payment_status AS "paymentStatus",
           created_at AS "createdAt", updated_at AS "updatedAt"
    FROM trips ORDER BY requested_at`))
    .map((r) => clean(r, [
      { base: 'pickup', field: 'pickupLocation' },
      { base: 'drop', field: 'dropLocation' },
      { base: 'actualDrop', field: 'actualDropLocation' },
    ])));

  write('ride-requests.json', (await q(`
    SELECT id, rider_id AS "riderId", vehicle_type_id AS "vehicleTypeId", city,
           pickup_address AS "pickupAddress", ${P('pickup_location', 'pickup')},
           drop_address AS "dropAddress", ${P('drop_location', 'drop')},
           estimated_distance_km AS "estimatedDistanceKm", estimated_duration_minutes AS "estimatedDurationMinutes",
           estimated_fare AS "estimatedFare", surge_multiplier AS "surgeMultiplier",
           payment_method AS "paymentMethod", promo_code_id AS "promoCodeId", status,
           search_radius_metres AS "searchRadiusMetres", drivers_notified AS "driversNotified",
           dispatch_attempts AS "dispatchAttempts", matched_trip_id AS "matchedTripId",
           cancellation_reason AS "cancellationReason", expires_at AS "expiresAt",
           created_at AS "createdAt", updated_at AS "updatedAt"
    FROM ride_requests ORDER BY created_at`))
    .map((r) => clean(r, [{ base: 'pickup', field: 'pickupLocation' }, { base: 'drop', field: 'dropLocation' }])));

  /*
   * Capped the same way the repositories cap it. The demo rides are short, so
   * every point fits; the limit is here so that a fixture file cannot quietly
   * become a megabyte of GPS if somebody seeds a long ride later.
   */
  write('trip-locations.json', (await q(`
    SELECT id::int AS id, trip_id AS "tripId", driver_id AS "driverId", ${P('location', 'location')},
           bearing, speed_kmph AS "speedKmph", accuracy_m AS "accuracyM",
           recorded_at AS "recordedAt"
    FROM trip_locations ORDER BY trip_id, recorded_at, id LIMIT 2000`))
    .map((r) => clean(r, [{ base: 'location', field: 'location' }])));

  write('trip-offers.json', (await q(`
    SELECT id, trip_id AS "tripId", ride_request_id AS "rideRequestId", driver_id AS "driverId",
           vehicle_id AS "vehicleId", wave, distance_metres AS "distanceMetres", status,
           offered_at AS "offeredAt", expires_at AS "expiresAt", responded_at AS "respondedAt",
           created_at AS "createdAt", updated_at AS "updatedAt"
    FROM trip_offers ORDER BY trip_id, wave, distance_metres`)).map((r) => clean(r)));

  write('sos-alerts.json', (await q(`
    SELECT id, trip_id AS "tripId", raised_by_type AS "raisedByType", raised_by_id AS "raisedById",
           ${P('location', 'location')}, status, note,
           acknowledged_by_admin_id AS "acknowledgedByAdminId", acknowledged_at AS "acknowledgedAt",
           resolved_at AS "resolvedAt", resolution_note AS "resolutionNote",
           created_at AS "createdAt", updated_at AS "updatedAt"
    FROM sos_alerts ORDER BY created_at`))
    .map((r) => clean(r, [{ base: 'location', field: 'location' }])));

  write('wallets.json', (await q(`
    SELECT id, owner_type AS "ownerType", owner_id AS "ownerId", balance, currency,
           is_locked AS "isLocked", created_at AS "createdAt", updated_at AS "updatedAt"
    FROM wallets ORDER BY created_at`)).map((r) => clean(r)));

  write('wallet-transactions.json', (await q(`
    SELECT id, wallet_id AS "walletId", type, category, amount, balance_before AS "balanceBefore",
           balance_after AS "balanceAfter", trip_id AS "tripId", payment_id AS "paymentId", reference,
           description, metadata, created_at AS "createdAt"
    FROM wallet_transactions ORDER BY created_at`)).map((r) => clean(r)));

  write('payments.json', (await q(`
    SELECT id, trip_id AS "tripId", rider_id AS "riderId", method, status, amount, gateway,
           gateway_order_id AS "gatewayOrderId", gateway_payment_id AS "gatewayPaymentId", upi_vpa AS "upiVpa",
           card_last4 AS "cardLast4", collected_by_driver AS "collectedByDriver", failure_reason AS "failureReason",
           refund_amount AS "refundAmount", refunded_at AS "refundedAt", paid_at AS "paidAt",
           created_at AS "createdAt", updated_at AS "updatedAt"
    FROM payments ORDER BY created_at`)).map((r) => clean(r)));

  write('ratings.json', (await q(`
    SELECT id, trip_id AS "tripId", role, rater_user_id AS "raterUserId", ratee_user_id AS "rateeUserId",
           driver_id AS "driverId", score, tags, comment, tip_amount AS "tipAmount", created_at AS "createdAt"
    FROM ratings ORDER BY created_at`)).map((r) => clean(r)));

  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
