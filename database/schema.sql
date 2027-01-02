-- =============================================================================
-- Sawaari — ride-hailing platform for Bihar (Patna, Gaya, Muzaffarpur, …)
-- Database schema — PostgreSQL 14+ with PostGIS 3.x
--
-- Load order:   psql -f schema.sql   then   psql -f seed_data.sql
--
-- Conventions
--   * Every table has a uuid primary key (gen_random_uuid, PG13+ builtin).
--   * Money is numeric(12,2) in INR. Never float.
--   * Geography columns are geography(Point, 4326) so ST_Distance returns metres.
--   * All timestamps are timestamptz, stored UTC, rendered in Asia/Kolkata.
--   * Soft delete via deleted_at where a row must survive for audit/legal reasons.
--   * Business rules that MUST hold regardless of which application writes to the
--     database live in triggers here, not only in the API layer. The API layer is
--     expected to mirror them (fail fast, better messages), never to contradict
--     them.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. Extensions
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- crypt()/gen_salt() for password hashes
CREATE EXTENSION IF NOT EXISTS citext;      -- case-insensitive email / promo codes
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- composite exclusion constraints

-- -----------------------------------------------------------------------------
-- 1. Enumerated types
-- -----------------------------------------------------------------------------
CREATE TYPE user_status                AS ENUM ('active', 'suspended', 'deleted');
CREATE TYPE driver_verification_status AS ENUM ('pending', 'documents_submitted', 'verified', 'rejected', 'suspended');
CREATE TYPE driver_availability        AS ENUM ('offline', 'online', 'on_trip');
CREATE TYPE vehicle_status             AS ENUM ('pending', 'active', 'inactive', 'rejected');
CREATE TYPE ride_request_status        AS ENUM ('searching', 'matched', 'no_drivers', 'expired', 'cancelled');
CREATE TYPE trip_status                AS ENUM ('requested', 'accepted', 'arrived', 'in_progress', 'completed', 'cancelled');
CREATE TYPE actor_type                 AS ENUM ('rider', 'driver', 'admin', 'system');
CREATE TYPE payment_method             AS ENUM ('cash', 'upi', 'card', 'wallet');
CREATE TYPE payment_status             AS ENUM ('pending', 'processing', 'success', 'failed', 'refunded');
CREATE TYPE wallet_owner_type          AS ENUM ('rider', 'driver');
CREATE TYPE wallet_txn_type            AS ENUM ('credit', 'debit');
CREATE TYPE wallet_txn_category        AS ENUM ('topup', 'trip_payment', 'trip_earning', 'commission', 'refund', 'promo_cashback', 'payout', 'adjustment', 'cancellation_fee');
CREATE TYPE promo_discount_type        AS ENUM ('flat', 'percentage');
CREATE TYPE rating_role                AS ENUM ('rider_to_driver', 'driver_to_rider');
CREATE TYPE sos_status                 AS ENUM ('raised', 'acknowledged', 'resolved', 'false_alarm');
CREATE TYPE notification_channel       AS ENUM ('push', 'sms', 'email', 'in_app');
CREATE TYPE notification_status        AS ENUM ('queued', 'sent', 'delivered', 'failed');
CREATE TYPE ticket_status              AS ENUM ('open', 'in_progress', 'waiting_on_user', 'resolved', 'closed');
CREATE TYPE ticket_priority            AS ENUM ('low', 'medium', 'high', 'urgent');
CREATE TYPE admin_role                 AS ENUM ('super_admin', 'ops_manager', 'support_agent', 'finance', 'read_only');
CREATE TYPE audit_action               AS ENUM ('insert', 'update', 'delete', 'login', 'logout', 'export');
CREATE TYPE offer_status               AS ENUM ('offered', 'accepted', 'declined', 'expired', 'superseded');

-- Fare is returned as one composite value so that the SQL function, the API's
-- pricing service and the mobile fare breakdown card all speak the same shape.
CREATE TYPE fare_breakdown AS (
    base_fare       numeric(12,2),
    distance_fare   numeric(12,2),
    time_fare       numeric(12,2),
    waiting_charge  numeric(12,2),
    night_surcharge numeric(12,2),
    surge_amount    numeric(12,2),
    platform_fee    numeric(12,2),
    subtotal        numeric(12,2),
    discount_amount numeric(12,2),
    total_fare      numeric(12,2)
);

CREATE TYPE commission_breakdown AS (
    commission_percent numeric(5,2),
    commission_amount  numeric(12,2),
    gst_on_commission  numeric(12,2),
    driver_earning     numeric(12,2)
);

-- Statuses in which a trip occupies a driver / a rider. Referenced by the
-- double-booking trigger and by the partial unique indexes below. Kept as an
-- IMMUTABLE function so it can be used inside index predicates' sibling logic
-- and inside triggers without duplicating the list.
CREATE FUNCTION trip_status_is_live(s trip_status) RETURNS boolean
    LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT s IN ('requested', 'accepted', 'arrived', 'in_progress') $$;

-- -----------------------------------------------------------------------------
-- 2. Shared helper functions
-- -----------------------------------------------------------------------------

-- Generic updated_at maintenance. Attached to every mutable table.
CREATE FUNCTION fn_set_updated_at() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

-- Human-facing trip reference, e.g. SWR-8F3K2Q. Collision-checked by the caller
-- through the unique constraint on trips.trip_code.
CREATE FUNCTION fn_generate_trip_code() RETURNS varchar
    LANGUAGE plpgsql VOLATILE AS
$$
DECLARE
    alphabet CONSTANT text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; -- no 0/O/1/I
    out_code text := 'SWR-';
BEGIN
    FOR i IN 1..6 LOOP
        out_code := out_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    END LOOP;
    RETURN out_code;
END;
$$;

-- Trip start OTP. Four digits, never 0000, leading zeros preserved.
CREATE FUNCTION fn_generate_trip_otp() RETURNS char(4)
    LANGUAGE sql VOLATILE AS
$$ SELECT lpad((1 + floor(random() * 9999))::int::text, 4, '0')::char(4) $$;

COMMIT;

BEGIN;

-- =============================================================================
-- 3. Identity
-- =============================================================================

-- Riders. A driver is also a user row (drivers.user_id) so that one phone
-- number, one login, one wallet identity works for both apps.
CREATE TABLE users (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name               varchar(120)    NOT NULL,
    phone                   varchar(16)     NOT NULL,          -- E.164, e.g. +919431012345
    email                   citext,
    password_hash           text,                              -- null when OTP-only login
    profile_photo_url       text,
    preferred_language      varchar(5)      NOT NULL DEFAULT 'en',  -- en | hi | bho
    city                    varchar(80),
    home_address            text,
    home_location           geography(Point, 4326),
    work_address            text,
    work_location           geography(Point, 4326),
    default_payment_method  payment_method  NOT NULL DEFAULT 'cash',
    referral_code           varchar(12),
    referred_by_user_id     uuid            REFERENCES users(id) ON DELETE SET NULL,
    rating_average          numeric(3,2)    NOT NULL DEFAULT 5.00 CHECK (rating_average BETWEEN 1.00 AND 5.00),
    rating_count            integer         NOT NULL DEFAULT 0   CHECK (rating_count >= 0),
    total_trips             integer         NOT NULL DEFAULT 0   CHECK (total_trips >= 0),
    status                  user_status     NOT NULL DEFAULT 'active',
    phone_verified_at       timestamptz,
    email_verified_at       timestamptz,
    last_active_at          timestamptz,
    created_at              timestamptz     NOT NULL DEFAULT now(),
    updated_at              timestamptz     NOT NULL DEFAULT now(),
    deleted_at              timestamptz,
    CONSTRAINT users_phone_format_chk CHECK (phone ~ '^\+91[6-9][0-9]{9}$')
);
CREATE UNIQUE INDEX uq_users_phone         ON users (phone)         WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_users_email         ON users (email)         WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_users_referral_code ON users (referral_code) WHERE referral_code IS NOT NULL;
CREATE INDEX idx_users_city   ON users (city) WHERE deleted_at IS NULL;
CREATE INDEX idx_users_status ON users (status);

COMMENT ON TABLE  users              IS 'Every human account. Drivers additionally have a row in drivers.';
COMMENT ON COLUMN users.rating_average IS 'Maintained by trg_ratings_update_aggregates. Do not write directly.';

-- Admin/back-office accounts are deliberately a separate table from users:
-- different auth surface, different session lifetime, different audit rules.
CREATE TABLE admin_users (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name       varchar(120) NOT NULL,
    email           citext       NOT NULL UNIQUE,
    phone           varchar(16),
    password_hash   text         NOT NULL,
    role            admin_role   NOT NULL DEFAULT 'read_only',
    city_scope      varchar(80)[],                    -- null = all cities
    is_active       boolean      NOT NULL DEFAULT true,
    last_login_at   timestamptz,
    created_at      timestamptz  NOT NULL DEFAULT now(),
    updated_at      timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_admin_users_role ON admin_users (role) WHERE is_active;

-- =============================================================================
-- 4. Fleet
-- =============================================================================

CREATE TABLE vehicle_types (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code            varchar(24)  NOT NULL UNIQUE,       -- auto | bike | cab_mini | cab_sedan | suv
    name            varchar(60)  NOT NULL,              -- "Auto"
    tagline         varchar(120),                       -- "Quick and easy"
    description     text,
    icon_key        varchar(40)  NOT NULL DEFAULT 'auto',
    seat_capacity   smallint     NOT NULL CHECK (seat_capacity BETWEEN 1 AND 8),
    display_order   smallint     NOT NULL DEFAULT 0,
    is_active       boolean      NOT NULL DEFAULT true,
    created_at      timestamptz  NOT NULL DEFAULT now(),
    updated_at      timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE drivers (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                 uuid            NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
    license_number          varchar(24)     NOT NULL,
    license_expiry          date            NOT NULL,
    license_photo_url       text,
    -- Only the last four digits of a government ID are ever stored.
    aadhaar_last4           char(4),
    aadhaar_verified        boolean         NOT NULL DEFAULT false,
    date_of_birth           date,
    address_line            text,
    city                    varchar(80)     NOT NULL,
    district                varchar(80),
    state                   varchar(80)     NOT NULL DEFAULT 'Bihar',
    pincode                 char(6),
    verification_status     driver_verification_status NOT NULL DEFAULT 'pending',
    verified_at             timestamptz,
    verified_by_admin_id    uuid            REFERENCES admin_users(id) ON DELETE SET NULL,
    rejection_reason        text,
    availability            driver_availability NOT NULL DEFAULT 'offline',
    active_vehicle_id       uuid,                       -- FK added after vehicles exists
    current_location        geography(Point, 4326),
    current_bearing         numeric(5,2)    CHECK (current_bearing IS NULL OR current_bearing BETWEEN 0 AND 360),
    location_updated_at     timestamptz,
    rating_average          numeric(3,2)    NOT NULL DEFAULT 5.00 CHECK (rating_average BETWEEN 1.00 AND 5.00),
    rating_count            integer         NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
    total_trips             integer         NOT NULL DEFAULT 0 CHECK (total_trips >= 0),
    total_earnings          numeric(14,2)   NOT NULL DEFAULT 0 CHECK (total_earnings >= 0),
    acceptance_rate         numeric(5,2)    NOT NULL DEFAULT 100.00 CHECK (acceptance_rate BETWEEN 0 AND 100),
    cancellation_rate       numeric(5,2)    NOT NULL DEFAULT 0.00 CHECK (cancellation_rate BETWEEN 0 AND 100),
    bank_account_name       varchar(120),
    bank_account_last4      char(4),
    bank_ifsc               varchar(11),
    upi_id                  varchar(80),
    onboarded_at            timestamptz,
    created_at              timestamptz     NOT NULL DEFAULT now(),
    updated_at              timestamptz     NOT NULL DEFAULT now(),
    deleted_at              timestamptz,
    CONSTRAINT drivers_verified_chk CHECK (
        (verification_status = 'verified' AND verified_at IS NOT NULL)
        OR verification_status <> 'verified'
    )
);
CREATE UNIQUE INDEX uq_drivers_license ON drivers (upper(license_number)) WHERE deleted_at IS NULL;
CREATE INDEX idx_drivers_availability ON drivers (availability) WHERE deleted_at IS NULL;
CREATE INDEX idx_drivers_city         ON drivers (city)         WHERE deleted_at IS NULL;
-- Nearest-driver search. GiST on geography gives metre-accurate KNN ordering.
CREATE INDEX idx_drivers_current_location ON drivers USING gist (current_location);

COMMENT ON COLUMN drivers.aadhaar_last4 IS 'Last four digits only — full Aadhaar numbers are never persisted.';

CREATE TABLE vehicles (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id               uuid            NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    vehicle_type_id         uuid            NOT NULL REFERENCES vehicle_types(id) ON DELETE RESTRICT,
    registration_number     varchar(15)     NOT NULL,          -- BR01PA1234
    make                    varchar(60),
    model                   varchar(60),
    colour                  varchar(40),
    manufacture_year        smallint        CHECK (manufacture_year BETWEEN 1990 AND 2100),
    rc_number               varchar(30),
    rc_expiry               date,
    insurance_policy_number varchar(40),
    insurance_expiry        date,
    permit_number           varchar(40),
    permit_expiry           date,
    fitness_expiry          date,
    puc_expiry              date,
    status                  vehicle_status  NOT NULL DEFAULT 'pending',
    created_at              timestamptz     NOT NULL DEFAULT now(),
    updated_at              timestamptz     NOT NULL DEFAULT now(),
    deleted_at              timestamptz,
    CONSTRAINT vehicles_regno_format_chk
        CHECK (upper(replace(registration_number, ' ', '')) ~ '^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{4}$')
);
CREATE UNIQUE INDEX uq_vehicles_regno ON vehicles (upper(replace(registration_number, ' ', ''))) WHERE deleted_at IS NULL;
CREATE INDEX idx_vehicles_driver ON vehicles (driver_id) WHERE deleted_at IS NULL;

ALTER TABLE drivers
    ADD CONSTRAINT drivers_active_vehicle_fk
    FOREIGN KEY (active_vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL;

-- =============================================================================
-- 5. Pricing configuration
-- =============================================================================

CREATE TABLE fare_rules (
    id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    city                        varchar(80)   NOT NULL,
    vehicle_type_id             uuid          NOT NULL REFERENCES vehicle_types(id) ON DELETE RESTRICT,
    base_fare                   numeric(10,2) NOT NULL CHECK (base_fare >= 0),
    base_distance_km            numeric(6,2)  NOT NULL DEFAULT 0 CHECK (base_distance_km >= 0),
    per_km_rate                 numeric(10,2) NOT NULL CHECK (per_km_rate >= 0),
    per_minute_rate             numeric(10,2) NOT NULL DEFAULT 0 CHECK (per_minute_rate >= 0),
    minimum_fare                numeric(10,2) NOT NULL DEFAULT 0 CHECK (minimum_fare >= 0),
    waiting_charge_per_minute   numeric(10,2) NOT NULL DEFAULT 0 CHECK (waiting_charge_per_minute >= 0),
    free_waiting_minutes        smallint      NOT NULL DEFAULT 3 CHECK (free_waiting_minutes >= 0),
    night_surcharge_percent     numeric(5,2)  NOT NULL DEFAULT 0 CHECK (night_surcharge_percent BETWEEN 0 AND 100),
    night_start_time            time          NOT NULL DEFAULT '23:00',
    night_end_time              time          NOT NULL DEFAULT '05:00',
    platform_fee                numeric(10,2) NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
    cancellation_fee            numeric(10,2) NOT NULL DEFAULT 0 CHECK (cancellation_fee >= 0),
    cancellation_grace_seconds  integer       NOT NULL DEFAULT 120 CHECK (cancellation_grace_seconds >= 0),
    currency                    char(3)       NOT NULL DEFAULT 'INR',
    effective_from              timestamptz   NOT NULL DEFAULT now(),
    effective_to                timestamptz,
    is_active                   boolean       NOT NULL DEFAULT true,
    created_at                  timestamptz   NOT NULL DEFAULT now(),
    updated_at                  timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT fare_rules_window_chk CHECK (effective_to IS NULL OR effective_to > effective_from)
);
-- At most one live rule per city + vehicle type.
CREATE UNIQUE INDEX uq_fare_rules_active ON fare_rules (lower(city), vehicle_type_id) WHERE is_active;
CREATE INDEX idx_fare_rules_lookup ON fare_rules (lower(city), vehicle_type_id, effective_from DESC);

CREATE TABLE surge_pricing (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    city            varchar(80)   NOT NULL,
    vehicle_type_id uuid          REFERENCES vehicle_types(id) ON DELETE CASCADE, -- null = all types
    zone_name       varchar(120)  NOT NULL,
    zone            geography(Polygon, 4326),                                     -- null = whole city
    multiplier      numeric(4,2)  NOT NULL CHECK (multiplier BETWEEN 1.00 AND 5.00),
    day_of_week     smallint      CHECK (day_of_week BETWEEN 0 AND 6),            -- null = every day
    start_time      time,
    end_time        time,
    reason          varchar(160),
    starts_at       timestamptz,
    ends_at         timestamptz,
    is_active       boolean       NOT NULL DEFAULT true,
    created_by_admin_id uuid      REFERENCES admin_users(id) ON DELETE SET NULL,
    created_at      timestamptz   NOT NULL DEFAULT now(),
    updated_at      timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT surge_window_chk CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX idx_surge_lookup ON surge_pricing (lower(city), vehicle_type_id) WHERE is_active;
CREATE INDEX idx_surge_zone   ON surge_pricing USING gist (zone) WHERE zone IS NOT NULL;

CREATE TABLE commission_settings (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    city                varchar(80),                                       -- null = all cities
    vehicle_type_id     uuid          REFERENCES vehicle_types(id) ON DELETE CASCADE, -- null = all types
    commission_percent  numeric(5,2)  NOT NULL CHECK (commission_percent BETWEEN 0 AND 100),
    min_commission      numeric(10,2) NOT NULL DEFAULT 0 CHECK (min_commission >= 0),
    max_commission      numeric(10,2) CHECK (max_commission IS NULL OR max_commission >= min_commission),
    gst_percent         numeric(5,2)  NOT NULL DEFAULT 0 CHECK (gst_percent BETWEEN 0 AND 100),
    effective_from      timestamptz   NOT NULL DEFAULT now(),
    effective_to        timestamptz,
    is_active           boolean       NOT NULL DEFAULT true,
    created_at          timestamptz   NOT NULL DEFAULT now(),
    updated_at          timestamptz   NOT NULL DEFAULT now()
);
-- Specificity order used by fn_trip_commission: city+type > city > type > global.
CREATE UNIQUE INDEX uq_commission_scope
    ON commission_settings (COALESCE(lower(city), '*'), COALESCE(vehicle_type_id, '00000000-0000-0000-0000-000000000000'::uuid))
    WHERE is_active;

CREATE TABLE promo_codes (
    id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code                        citext              NOT NULL UNIQUE,
    title                       varchar(120)        NOT NULL,
    description                 text,
    discount_type               promo_discount_type NOT NULL,
    discount_value              numeric(10,2)       NOT NULL CHECK (discount_value > 0),
    max_discount_amount         numeric(10,2)       CHECK (max_discount_amount IS NULL OR max_discount_amount > 0),
    min_fare_amount             numeric(10,2)       NOT NULL DEFAULT 0 CHECK (min_fare_amount >= 0),
    applicable_cities           varchar(80)[],                       -- null = all cities
    applicable_vehicle_type_ids uuid[],                              -- null = all types
    first_ride_only             boolean             NOT NULL DEFAULT false,
    usage_limit_total           integer             CHECK (usage_limit_total IS NULL OR usage_limit_total > 0),
    usage_limit_per_user        integer             NOT NULL DEFAULT 1 CHECK (usage_limit_per_user > 0),
    times_used                  integer             NOT NULL DEFAULT 0 CHECK (times_used >= 0),
    valid_from                  timestamptz         NOT NULL DEFAULT now(),
    valid_to                    timestamptz         NOT NULL,
    is_active                   boolean             NOT NULL DEFAULT true,
    created_by_admin_id         uuid                REFERENCES admin_users(id) ON DELETE SET NULL,
    created_at                  timestamptz         NOT NULL DEFAULT now(),
    updated_at                  timestamptz         NOT NULL DEFAULT now(),
    CONSTRAINT promo_window_chk     CHECK (valid_to > valid_from),
    CONSTRAINT promo_percentage_chk CHECK (discount_type <> 'percentage' OR discount_value <= 100)
);
CREATE INDEX idx_promo_active ON promo_codes (valid_from, valid_to) WHERE is_active;

COMMIT;

BEGIN;

-- =============================================================================
-- 6. Ride lifecycle
-- =============================================================================

-- A rider's intent to travel. Lives from "Book Auto" until a driver accepts
-- (-> matched, producing a trip) or the search gives up (-> no_drivers/expired).
CREATE TABLE ride_requests (
    id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    rider_id                    uuid                NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    vehicle_type_id             uuid                NOT NULL REFERENCES vehicle_types(id) ON DELETE RESTRICT,
    city                        varchar(80)         NOT NULL,
    pickup_address              text                NOT NULL,
    pickup_location             geography(Point, 4326) NOT NULL,
    drop_address                text                NOT NULL,
    drop_location               geography(Point, 4326) NOT NULL,
    estimated_distance_km       numeric(8,2)        NOT NULL CHECK (estimated_distance_km >= 0),
    estimated_duration_minutes  integer             NOT NULL CHECK (estimated_duration_minutes >= 0),
    estimated_fare              numeric(12,2)       NOT NULL CHECK (estimated_fare >= 0),
    surge_multiplier            numeric(4,2)        NOT NULL DEFAULT 1.00 CHECK (surge_multiplier BETWEEN 1.00 AND 5.00),
    payment_method              payment_method      NOT NULL DEFAULT 'cash',
    promo_code_id               uuid                REFERENCES promo_codes(id) ON DELETE SET NULL,
    status                      ride_request_status NOT NULL DEFAULT 'searching',
    search_radius_metres        integer             NOT NULL DEFAULT 3000 CHECK (search_radius_metres > 0),
    drivers_notified            integer             NOT NULL DEFAULT 0 CHECK (drivers_notified >= 0),
    dispatch_attempts           integer             NOT NULL DEFAULT 0 CHECK (dispatch_attempts >= 0),
    matched_trip_id             uuid,                                   -- FK added after trips exists
    cancellation_reason         text,
    expires_at                  timestamptz         NOT NULL DEFAULT now() + interval '5 minutes',
    created_at                  timestamptz         NOT NULL DEFAULT now(),
    updated_at                  timestamptz         NOT NULL DEFAULT now()
);
CREATE INDEX idx_ride_requests_rider  ON ride_requests (rider_id, created_at DESC);
CREATE INDEX idx_ride_requests_open   ON ride_requests (city, vehicle_type_id) WHERE status = 'searching';
CREATE INDEX idx_ride_requests_pickup ON ride_requests USING gist (pickup_location);

-- The trip itself. One row per accepted ride; the money columns are the
-- authoritative record and are written by triggers, not by the application.
CREATE TABLE trips (
    id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_code                   varchar(12)     NOT NULL DEFAULT fn_generate_trip_code(),
    ride_request_id             uuid            REFERENCES ride_requests(id) ON DELETE SET NULL,
    rider_id                    uuid            NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    driver_id                   uuid            REFERENCES drivers(id) ON DELETE RESTRICT,
    vehicle_id                  uuid            REFERENCES vehicles(id) ON DELETE RESTRICT,
    vehicle_type_id             uuid            NOT NULL REFERENCES vehicle_types(id) ON DELETE RESTRICT,
    city                        varchar(80)     NOT NULL,

    pickup_address              text            NOT NULL,
    pickup_location             geography(Point, 4326) NOT NULL,
    drop_address                text            NOT NULL,
    drop_location               geography(Point, 4326) NOT NULL,
    actual_drop_address         text,
    actual_drop_location        geography(Point, 4326),

    status                      trip_status     NOT NULL DEFAULT 'requested',
    otp                         char(4)         NOT NULL DEFAULT fn_generate_trip_otp(),
    otp_verified_at             timestamptz,

    requested_at                timestamptz     NOT NULL DEFAULT now(),
    accepted_at                 timestamptz,
    arrived_at                  timestamptz,
    started_at                  timestamptz,
    completed_at                timestamptz,
    cancelled_at                timestamptz,
    cancelled_by_type           actor_type,
    cancelled_by_id             uuid,
    cancellation_reason         text,

    estimated_distance_km       numeric(8,2)    NOT NULL DEFAULT 0 CHECK (estimated_distance_km >= 0),
    estimated_duration_minutes  integer         NOT NULL DEFAULT 0 CHECK (estimated_duration_minutes >= 0),
    distance_km                 numeric(8,2)    NOT NULL DEFAULT 0 CHECK (distance_km >= 0),
    duration_minutes            integer         NOT NULL DEFAULT 0 CHECK (duration_minutes >= 0),
    waiting_minutes             integer         NOT NULL DEFAULT 0 CHECK (waiting_minutes >= 0),

    fare_rule_id                uuid            REFERENCES fare_rules(id) ON DELETE SET NULL,
    surge_multiplier            numeric(4,2)    NOT NULL DEFAULT 1.00 CHECK (surge_multiplier BETWEEN 1.00 AND 5.00),
    base_fare                   numeric(12,2)   NOT NULL DEFAULT 0 CHECK (base_fare >= 0),
    distance_fare               numeric(12,2)   NOT NULL DEFAULT 0 CHECK (distance_fare >= 0),
    time_fare                   numeric(12,2)   NOT NULL DEFAULT 0 CHECK (time_fare >= 0),
    waiting_charge              numeric(12,2)   NOT NULL DEFAULT 0 CHECK (waiting_charge >= 0),
    night_surcharge             numeric(12,2)   NOT NULL DEFAULT 0 CHECK (night_surcharge >= 0),
    surge_amount                numeric(12,2)   NOT NULL DEFAULT 0 CHECK (surge_amount >= 0),
    platform_fee                numeric(12,2)   NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
    promo_code_id               uuid            REFERENCES promo_codes(id) ON DELETE SET NULL,
    discount_amount             numeric(12,2)   NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    total_fare                  numeric(12,2)   NOT NULL DEFAULT 0 CHECK (total_fare >= 0),

    commission_percent          numeric(5,2)    NOT NULL DEFAULT 0 CHECK (commission_percent BETWEEN 0 AND 100),
    commission_amount           numeric(12,2)   NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
    gst_on_commission           numeric(12,2)   NOT NULL DEFAULT 0 CHECK (gst_on_commission >= 0),
    driver_earning              numeric(12,2)   NOT NULL DEFAULT 0 CHECK (driver_earning >= 0),

    payment_method              payment_method  NOT NULL DEFAULT 'cash',
    payment_status              payment_status  NOT NULL DEFAULT 'pending',

    created_at                  timestamptz     NOT NULL DEFAULT now(),
    updated_at                  timestamptz     NOT NULL DEFAULT now(),

    CONSTRAINT trips_trip_code_uq      UNIQUE (trip_code),
    CONSTRAINT trips_otp_format_chk    CHECK (otp ~ '^[0-9]{4}$'),
    -- A trip past 'requested' must have a driver and a vehicle attached.
    CONSTRAINT trips_assignment_chk    CHECK (status = 'requested' OR status = 'cancelled' OR (driver_id IS NOT NULL AND vehicle_id IS NOT NULL)),
    CONSTRAINT trips_completed_chk     CHECK (status <> 'completed' OR (completed_at IS NOT NULL AND started_at IS NOT NULL)),
    CONSTRAINT trips_cancelled_chk     CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancelled_by_type IS NOT NULL)),
    CONSTRAINT trips_discount_chk      CHECK (discount_amount <= base_fare + distance_fare + time_fare + waiting_charge + night_surcharge + surge_amount + platform_fee),
    CONSTRAINT trips_earning_chk       CHECK (driver_earning <= total_fare)
);

ALTER TABLE ride_requests
    ADD CONSTRAINT ride_requests_matched_trip_fk
    FOREIGN KEY (matched_trip_id) REFERENCES trips(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- Double-booking prevention, enforced by the database itself.
-- A driver may hold at most one live trip; a rider may hold at most one live
-- trip. These partial unique indexes are the hard guarantee; the trigger below
-- exists only to turn the index violation into a readable domain error before
-- it happens.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX uq_trips_one_live_per_driver ON trips (driver_id)
    WHERE driver_id IS NOT NULL AND status IN ('requested', 'accepted', 'arrived', 'in_progress');
CREATE UNIQUE INDEX uq_trips_one_live_per_rider  ON trips (rider_id)
    WHERE status IN ('requested', 'accepted', 'arrived', 'in_progress');

CREATE INDEX idx_trips_rider          ON trips (rider_id, requested_at DESC);
CREATE INDEX idx_trips_driver         ON trips (driver_id, requested_at DESC);
CREATE INDEX idx_trips_status         ON trips (status);
-- Ranged rather than date-truncated: timestamptz -> date is only STABLE, so it
-- cannot appear in an index expression. Range scans on these serve the same
-- daily reports (driver Earnings screen, ops day view).
CREATE INDEX idx_trips_city_day       ON trips (city, requested_at DESC);
CREATE INDEX idx_trips_completed_day  ON trips (driver_id, completed_at DESC) WHERE status = 'completed';
CREATE INDEX idx_trips_pickup_geo     ON trips USING gist (pickup_location);

COMMENT ON COLUMN trips.total_fare     IS 'Written by trg_trips_price_on_complete. Application code must not set it directly.';
COMMENT ON COLUMN trips.driver_earning IS 'total_fare - commission_amount. Written by trg_trips_price_on_complete.';
COMMENT ON COLUMN trips.otp            IS 'Four-digit start OTP. Driver must enter it to move arrived -> in_progress.';

-- Immutable audit of every status transition, written by trigger.
CREATE TABLE trip_status_history (
    id              bigserial PRIMARY KEY,
    trip_id         uuid        NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    from_status     trip_status,
    to_status       trip_status NOT NULL,
    changed_by_type actor_type  NOT NULL DEFAULT 'system',
    changed_by_id   uuid,
    location        geography(Point, 4326),
    note            text,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_trip_status_history_trip ON trip_status_history (trip_id, created_at);

-- High-volume GPS breadcrumb trail. Append-only; partition by month in prod.
CREATE TABLE trip_locations (
    id          bigserial PRIMARY KEY,
    trip_id     uuid        NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    driver_id   uuid        NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    location    geography(Point, 4326) NOT NULL,
    bearing     numeric(5,2) CHECK (bearing IS NULL OR bearing BETWEEN 0 AND 360),
    speed_kmph  numeric(6,2) CHECK (speed_kmph IS NULL OR speed_kmph >= 0),
    accuracy_m  numeric(6,2) CHECK (accuracy_m IS NULL OR accuracy_m >= 0),
    recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_trip_locations_trip ON trip_locations (trip_id, recorded_at);
CREATE INDEX idx_trip_locations_geo  ON trip_locations USING gist (location);

-- =============================================================================
-- 7. Money
-- =============================================================================

CREATE TABLE wallets (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_type  wallet_owner_type NOT NULL,
    owner_id    uuid              NOT NULL,          -- users.id for rider, drivers.id for driver
    balance     numeric(14,2)     NOT NULL DEFAULT 0 CHECK (balance >= 0),
    currency    char(3)           NOT NULL DEFAULT 'INR',
    is_locked   boolean           NOT NULL DEFAULT false,
    created_at  timestamptz       NOT NULL DEFAULT now(),
    updated_at  timestamptz       NOT NULL DEFAULT now(),
    CONSTRAINT wallets_owner_uq UNIQUE (owner_type, owner_id)
);

COMMENT ON COLUMN wallets.balance IS 'Derived state. Only trg_wallet_txn_apply may change it.';

CREATE TABLE payments (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id             uuid            NOT NULL REFERENCES trips(id) ON DELETE RESTRICT,
    rider_id            uuid            NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    method              payment_method  NOT NULL,
    status              payment_status  NOT NULL DEFAULT 'pending',
    amount              numeric(12,2)   NOT NULL CHECK (amount >= 0),
    gateway             varchar(40),
    gateway_order_id    varchar(120),
    gateway_payment_id  varchar(120),
    gateway_signature   text,
    upi_vpa             varchar(80),
    card_last4          char(4),
    collected_by_driver boolean         NOT NULL DEFAULT false,   -- cash trips
    failure_reason      text,
    refund_amount       numeric(12,2)   NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
    refunded_at         timestamptz,
    paid_at             timestamptz,
    created_at          timestamptz     NOT NULL DEFAULT now(),
    updated_at          timestamptz     NOT NULL DEFAULT now(),
    CONSTRAINT payments_refund_chk CHECK (refund_amount <= amount)
);
-- One successful payment per trip, ever.
CREATE UNIQUE INDEX uq_payments_success_per_trip ON payments (trip_id) WHERE status = 'success';
CREATE UNIQUE INDEX uq_payments_gateway_payment  ON payments (gateway, gateway_payment_id)
    WHERE gateway_payment_id IS NOT NULL;
CREATE INDEX idx_payments_trip  ON payments (trip_id);
CREATE INDEX idx_payments_rider ON payments (rider_id, created_at DESC);

CREATE TABLE wallet_transactions (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_id       uuid                NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
    type            wallet_txn_type     NOT NULL,
    category        wallet_txn_category NOT NULL,
    amount          numeric(14,2)       NOT NULL CHECK (amount > 0),
    balance_before  numeric(14,2)       NOT NULL,
    balance_after   numeric(14,2)       NOT NULL,
    trip_id         uuid                REFERENCES trips(id) ON DELETE SET NULL,
    payment_id      uuid                REFERENCES payments(id) ON DELETE SET NULL,
    reference       varchar(120),                       -- idempotency key
    description     varchar(240),
    metadata        jsonb               NOT NULL DEFAULT '{}'::jsonb,
    created_at      timestamptz         NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_wallet_txn_reference ON wallet_transactions (reference) WHERE reference IS NOT NULL;
CREATE INDEX idx_wallet_txn_wallet ON wallet_transactions (wallet_id, created_at DESC);
CREATE INDEX idx_wallet_txn_trip   ON wallet_transactions (trip_id) WHERE trip_id IS NOT NULL;

COMMENT ON COLUMN wallet_transactions.balance_before IS 'Set by trg_wallet_txn_apply — supplying it from the application is ignored.';

-- =============================================================================
-- 8. Trust, safety and support
-- =============================================================================

CREATE TABLE ratings (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id         uuid        NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    role            rating_role NOT NULL,
    rater_user_id   uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    ratee_user_id   uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    driver_id       uuid        REFERENCES drivers(id) ON DELETE CASCADE,
    score           smallint    NOT NULL CHECK (score BETWEEN 1 AND 5),
    tags            varchar(40)[] NOT NULL DEFAULT '{}',
    comment         text,
    tip_amount      numeric(10,2) NOT NULL DEFAULT 0 CHECK (tip_amount >= 0),
    created_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ratings_one_per_side UNIQUE (trip_id, role),
    CONSTRAINT ratings_self_chk CHECK (rater_user_id <> ratee_user_id)
);
CREATE INDEX idx_ratings_driver ON ratings (driver_id, created_at DESC) WHERE driver_id IS NOT NULL;
CREATE INDEX idx_ratings_ratee  ON ratings (ratee_user_id);

CREATE TABLE sos_alerts (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id                 uuid        REFERENCES trips(id) ON DELETE SET NULL,
    raised_by_type          actor_type  NOT NULL,
    raised_by_id            uuid        NOT NULL,
    location                geography(Point, 4326),
    status                  sos_status  NOT NULL DEFAULT 'raised',
    note                    text,
    acknowledged_by_admin_id uuid       REFERENCES admin_users(id) ON DELETE SET NULL,
    acknowledged_at         timestamptz,
    resolved_at             timestamptz,
    resolution_note         text,
    created_at              timestamptz NOT NULL DEFAULT now(),
    updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_sos_open ON sos_alerts (created_at DESC) WHERE status IN ('raised', 'acknowledged');
CREATE INDEX idx_sos_trip ON sos_alerts (trip_id);

CREATE TABLE notifications (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_type  actor_type          NOT NULL,
    recipient_id    uuid                NOT NULL,
    channel         notification_channel NOT NULL DEFAULT 'push',
    title           varchar(160)        NOT NULL,
    body            text                NOT NULL,
    data            jsonb               NOT NULL DEFAULT '{}'::jsonb,
    trip_id         uuid                REFERENCES trips(id) ON DELETE CASCADE,
    status          notification_status NOT NULL DEFAULT 'queued',
    is_read         boolean             NOT NULL DEFAULT false,
    read_at         timestamptz,
    sent_at         timestamptz,
    failure_reason  text,
    created_at      timestamptz         NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_inbox ON notifications (recipient_type, recipient_id, created_at DESC);
CREATE INDEX idx_notifications_unread ON notifications (recipient_type, recipient_id) WHERE NOT is_read;

CREATE TABLE support_tickets (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_number       varchar(16)     NOT NULL UNIQUE,
    raised_by_type      actor_type      NOT NULL,
    raised_by_id        uuid            NOT NULL,
    trip_id             uuid            REFERENCES trips(id) ON DELETE SET NULL,
    category            varchar(60)     NOT NULL,
    subject             varchar(200)    NOT NULL,
    description         text            NOT NULL,
    status              ticket_status   NOT NULL DEFAULT 'open',
    priority            ticket_priority NOT NULL DEFAULT 'medium',
    assigned_to_admin_id uuid           REFERENCES admin_users(id) ON DELETE SET NULL,
    resolution          text,
    resolved_at         timestamptz,
    closed_at           timestamptz,
    created_at          timestamptz     NOT NULL DEFAULT now(),
    updated_at          timestamptz     NOT NULL DEFAULT now()
);
CREATE INDEX idx_tickets_open     ON support_tickets (priority, created_at) WHERE status IN ('open', 'in_progress');
CREATE INDEX idx_tickets_raised_by ON support_tickets (raised_by_type, raised_by_id, created_at DESC);

CREATE TABLE audit_logs (
    id              bigserial PRIMARY KEY,
    actor_type      actor_type   NOT NULL DEFAULT 'system',
    actor_id        uuid,
    action          audit_action NOT NULL,
    entity_table    varchar(64)  NOT NULL,
    entity_id       uuid,
    changed_columns varchar(64)[],
    before_data     jsonb,
    after_data      jsonb,
    ip_address      inet,
    user_agent      text,
    created_at      timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_entity ON audit_logs (entity_table, entity_id, created_at DESC);
CREATE INDEX idx_audit_actor  ON audit_logs (actor_type, actor_id, created_at DESC);

COMMIT;

BEGIN;

-- =============================================================================
-- 9. Pricing functions
--
-- These are the single source of truth for money. The NestJS PricingService
-- mirrors this arithmetic so a quote shown in the app equals the fare the
-- database writes on completion; the unit tests in backend/test assert the two
-- agree. If you change a formula here, change it there in the same commit.
-- =============================================================================

CREATE FUNCTION fn_calculate_fare(
    p_city              text,
    p_vehicle_type_id   uuid,
    p_distance_km       numeric,
    p_duration_minutes  integer,
    p_waiting_minutes   integer     DEFAULT 0,
    p_surge_multiplier  numeric     DEFAULT 1.00,
    p_promo_code_id     uuid        DEFAULT NULL,
    p_at                timestamptz DEFAULT now()
) RETURNS fare_breakdown
LANGUAGE plpgsql STABLE AS
$fn$
DECLARE
    r         fare_rules%ROWTYPE;
    promo     promo_codes%ROWTYPE;
    fb        fare_breakdown;
    local_t   time;
    is_night  boolean := false;
    billable  numeric(12,2);
    ride_sub  numeric(12,2);
    top_up    numeric(12,2);
BEGIN
    SELECT * INTO r
      FROM fare_rules
     WHERE lower(city) = lower(p_city)
       AND vehicle_type_id = p_vehicle_type_id
       AND is_active
       AND effective_from <= p_at
       AND (effective_to IS NULL OR effective_to > p_at)
     ORDER BY effective_from DESC
     LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'SAWAARI_NO_FARE_RULE: no active fare rule for city "%" and vehicle type %', p_city, p_vehicle_type_id
            USING ERRCODE = 'P0002';
    END IF;

    billable          := GREATEST(COALESCE(p_distance_km, 0) - r.base_distance_km, 0);
    fb.base_fare      := r.base_fare;
    fb.distance_fare  := ROUND(billable * r.per_km_rate, 2);
    fb.time_fare      := ROUND(GREATEST(COALESCE(p_duration_minutes, 0), 0) * r.per_minute_rate, 2);
    fb.waiting_charge := ROUND(GREATEST(COALESCE(p_waiting_minutes, 0) - r.free_waiting_minutes, 0) * r.waiting_charge_per_minute, 2);

    ride_sub := fb.base_fare + fb.distance_fare + fb.time_fare + fb.waiting_charge;

    -- Night surcharge is evaluated in Asia/Kolkata local time and may wrap midnight.
    IF r.night_surcharge_percent > 0 THEN
        local_t := (p_at AT TIME ZONE 'Asia/Kolkata')::time;
        IF r.night_start_time <= r.night_end_time THEN
            is_night := local_t >= r.night_start_time AND local_t < r.night_end_time;
        ELSE
            is_night := local_t >= r.night_start_time OR local_t < r.night_end_time;
        END IF;
    END IF;

    fb.night_surcharge := CASE WHEN is_night THEN ROUND(ride_sub * r.night_surcharge_percent / 100, 2) ELSE 0 END;
    fb.surge_amount    := ROUND(ride_sub * (GREATEST(COALESCE(p_surge_multiplier, 1.00), 1.00) - 1.00), 2);
    fb.platform_fee    := r.platform_fee;
    fb.subtotal        := ride_sub + fb.night_surcharge + fb.surge_amount + fb.platform_fee;

    -- A minimum fare tops up the base component so the components still add up
    -- to the subtotal shown on the fare-breakdown card.
    IF fb.subtotal < r.minimum_fare THEN
        top_up       := r.minimum_fare - fb.subtotal;
        fb.base_fare := fb.base_fare + top_up;
        fb.subtotal  := r.minimum_fare;
    END IF;

    fb.discount_amount := 0;
    IF p_promo_code_id IS NOT NULL THEN
        SELECT * INTO promo
          FROM promo_codes
         WHERE id = p_promo_code_id
           AND is_active
           AND valid_from <= p_at
           AND valid_to   >  p_at;

        IF FOUND AND fb.subtotal >= promo.min_fare_amount THEN
            fb.discount_amount := CASE promo.discount_type
                WHEN 'flat'       THEN promo.discount_value
                WHEN 'percentage' THEN ROUND(fb.subtotal * promo.discount_value / 100, 2)
            END;
            IF promo.max_discount_amount IS NOT NULL THEN
                fb.discount_amount := LEAST(fb.discount_amount, promo.max_discount_amount);
            END IF;
            fb.discount_amount := LEAST(fb.discount_amount, fb.subtotal);
        END IF;
    END IF;

    -- Riders are charged whole rupees.
    fb.total_fare := GREATEST(ROUND(fb.subtotal - fb.discount_amount, 0), 0);
    RETURN fb;
END;
$fn$;

COMMENT ON FUNCTION fn_calculate_fare IS
'Authoritative fare calculation. Mirrored by backend PricingService; see backend/test/pricing.service.spec.ts.';

CREATE FUNCTION fn_trip_commission(
    p_city            text,
    p_vehicle_type_id uuid,
    p_total_fare      numeric,
    p_at              timestamptz DEFAULT now()
) RETURNS commission_breakdown
LANGUAGE plpgsql STABLE AS
$fn$
DECLARE
    c  commission_settings%ROWTYPE;
    cb commission_breakdown;
BEGIN
    -- Most specific active scope wins: city+type > city > type > global.
    SELECT * INTO c
      FROM commission_settings
     WHERE is_active
       AND effective_from <= p_at
       AND (effective_to IS NULL OR effective_to > p_at)
       AND (city IS NULL OR lower(city) = lower(p_city))
       AND (vehicle_type_id IS NULL OR vehicle_type_id = p_vehicle_type_id)
     ORDER BY (city IS NOT NULL) DESC, (vehicle_type_id IS NOT NULL) DESC, effective_from DESC
     LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'SAWAARI_NO_COMMISSION_SETTING: no active commission setting for city "%" / vehicle type %', p_city, p_vehicle_type_id
            USING ERRCODE = 'P0002';
    END IF;

    cb.commission_percent := c.commission_percent;
    cb.commission_amount  := ROUND(COALESCE(p_total_fare, 0) * c.commission_percent / 100, 2);
    cb.commission_amount  := GREATEST(cb.commission_amount, c.min_commission);
    IF c.max_commission IS NOT NULL THEN
        cb.commission_amount := LEAST(cb.commission_amount, c.max_commission);
    END IF;
    cb.commission_amount  := LEAST(cb.commission_amount, COALESCE(p_total_fare, 0));
    -- GST is charged on the platform's commission and is borne by the platform,
    -- so it does not reduce the driver's take-home.
    cb.gst_on_commission  := ROUND(cb.commission_amount * c.gst_percent / 100, 2);
    cb.driver_earning     := COALESCE(p_total_fare, 0) - cb.commission_amount;
    RETURN cb;
END;
$fn$;

-- Dispatch helper: verified, online drivers of the right vehicle type within
-- p_radius_metres, nearest first. Uses the GiST index on drivers.current_location.
CREATE FUNCTION fn_nearby_drivers(
    p_location        geography(Point, 4326),
    p_vehicle_type_id uuid,
    p_radius_metres   integer DEFAULT 3000,
    p_limit           integer DEFAULT 10,
    p_stale_after     interval DEFAULT interval '2 minutes'
) RETURNS TABLE (
    driver_id       uuid,
    vehicle_id      uuid,
    full_name       varchar(120),
    rating_average  numeric(3,2),
    distance_metres numeric
)
LANGUAGE sql STABLE AS
$fn$
    SELECT d.id,
           v.id,
           u.full_name,
           d.rating_average,
           ROUND(ST_Distance(d.current_location, p_location)::numeric, 1)
      FROM drivers d
      JOIN users    u ON u.id = d.user_id
      JOIN vehicles v ON v.id = d.active_vehicle_id
     WHERE d.deleted_at IS NULL
       AND d.verification_status = 'verified'
       AND d.availability = 'online'
       AND d.current_location IS NOT NULL
       AND d.location_updated_at > now() - p_stale_after
       AND v.status = 'active'
       AND v.vehicle_type_id = p_vehicle_type_id
       AND ST_DWithin(d.current_location, p_location, p_radius_metres)
     ORDER BY d.current_location <-> p_location
     LIMIT p_limit;
$fn$;

CREATE SEQUENCE support_ticket_number_seq START 1001;
CREATE FUNCTION fn_generate_ticket_number() RETURNS varchar
    LANGUAGE sql VOLATILE AS
$fn$ SELECT 'SWR-T' || lpad(nextval('support_ticket_number_seq')::text, 6, '0') $fn$;

ALTER TABLE support_tickets ALTER COLUMN ticket_number SET DEFAULT fn_generate_ticket_number();

-- Actor of the current statement, if the application set it:
--   SET LOCAL app.actor_type = 'driver'; SET LOCAL app.actor_id = '<uuid>';
CREATE FUNCTION fn_current_actor_type() RETURNS actor_type
    LANGUAGE plpgsql STABLE AS
$fn$
DECLARE v text := NULLIF(current_setting('app.actor_type', true), '');
BEGIN
    IF v IN ('rider', 'driver', 'admin', 'system') THEN
        RETURN v::actor_type;
    END IF;
    RETURN 'system'::actor_type;
END;
$fn$;

CREATE FUNCTION fn_current_actor_id() RETURNS uuid
    LANGUAGE plpgsql STABLE AS
$fn$
DECLARE v text := NULLIF(current_setting('app.actor_id', true), '');
BEGIN
    RETURN v::uuid;
EXCEPTION WHEN others THEN
    RETURN NULL;
END;
$fn$;

COMMIT;

BEGIN;

-- =============================================================================
-- 10. Trip lifecycle triggers
--
-- BEFORE-row triggers fire in name order, hence the numeric prefixes:
--   10 validate transition -> 20 prevent double booking -> 30 price
-- =============================================================================

-- Only these transitions are legal. The API's TripsService enforces the same
-- table; this trigger is the backstop for admin tooling, scripts and migrations.
CREATE FUNCTION fn_trips_validate_transition() RETURNS trigger
LANGUAGE plpgsql AS
$fn$
DECLARE
    ok boolean;
BEGIN
    IF OLD.status = NEW.status THEN
        RETURN NEW;
    END IF;

    ok := CASE OLD.status
            WHEN 'requested'   THEN NEW.status IN ('accepted', 'cancelled')
            WHEN 'accepted'    THEN NEW.status IN ('arrived', 'cancelled')
            WHEN 'arrived'     THEN NEW.status IN ('in_progress', 'cancelled')
            WHEN 'in_progress' THEN NEW.status IN ('completed', 'cancelled')
            ELSE false                                   -- completed / cancelled are terminal
          END;

    IF NOT ok THEN
        RAISE EXCEPTION 'SAWAARI_INVALID_TRIP_TRANSITION: trip % cannot move from % to %', NEW.trip_code, OLD.status, NEW.status
            USING ERRCODE = '22023';
    END IF;

    -- A ride only starts once the rider's OTP has been verified.
    IF NEW.status = 'in_progress' AND NEW.otp_verified_at IS NULL THEN
        RAISE EXCEPTION 'SAWAARI_OTP_NOT_VERIFIED: trip % cannot start before the start OTP is verified', NEW.trip_code
            USING ERRCODE = '22023';
    END IF;

    IF NEW.status = 'cancelled' AND NEW.cancelled_at IS NULL THEN
        NEW.cancelled_at := now();
    END IF;
    IF NEW.status = 'accepted'    AND NEW.accepted_at IS NULL THEN NEW.accepted_at := now(); END IF;
    IF NEW.status = 'arrived'     AND NEW.arrived_at  IS NULL THEN NEW.arrived_at  := now(); END IF;
    IF NEW.status = 'in_progress' AND NEW.started_at  IS NULL THEN NEW.started_at  := now(); END IF;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_trips_10_validate_transition
    BEFORE UPDATE OF status ON trips
    FOR EACH ROW EXECUTE FUNCTION fn_trips_validate_transition();

-- ---------------------------------------------------------------------------
-- Double-booking prevention. uq_trips_one_live_per_driver / _rider already make
-- this impossible; this trigger converts the raw index violation into a domain
-- error the API can map to HTTP 409 with a useful message.
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_trips_prevent_double_booking() RETURNS trigger
LANGUAGE plpgsql AS
$fn$
DECLARE
    clash_code varchar(12);
BEGIN
    IF NOT trip_status_is_live(NEW.status) THEN
        RETURN NEW;
    END IF;

    IF NEW.driver_id IS NOT NULL THEN
        SELECT t.trip_code INTO clash_code
          FROM trips t
         WHERE t.driver_id = NEW.driver_id
           AND t.id <> NEW.id
           AND trip_status_is_live(t.status)
         LIMIT 1;
        IF FOUND THEN
            RAISE EXCEPTION 'SAWAARI_DRIVER_BUSY: driver % already has live trip %', NEW.driver_id, clash_code
                USING ERRCODE = '23505';
        END IF;
    END IF;

    SELECT t.trip_code INTO clash_code
      FROM trips t
     WHERE t.rider_id = NEW.rider_id
       AND t.id <> NEW.id
       AND trip_status_is_live(t.status)
     LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'SAWAARI_RIDER_BUSY: rider % already has live trip %', NEW.rider_id, clash_code
            USING ERRCODE = '23505';
    END IF;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_trips_20_prevent_double_booking
    BEFORE INSERT OR UPDATE ON trips
    FOR EACH ROW EXECUTE FUNCTION fn_trips_prevent_double_booking();

-- ---------------------------------------------------------------------------
-- Settlement. When a trip reaches 'completed' the database prices it itself, so
-- no client can decide what a ride cost or what a driver earned.
-- Escape hatch for support adjustments:  SET LOCAL app.skip_fare_recalc = 'on';
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_trips_price() RETURNS trigger
LANGUAGE plpgsql AS
$fn$
DECLARE
    fb fare_breakdown;
    cb commission_breakdown;
    becoming_complete boolean;
BEGIN
    becoming_complete := NEW.status = 'completed'
        AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'completed'::trip_status);

    IF NOT becoming_complete THEN
        RETURN NEW;
    END IF;

    IF NEW.completed_at IS NULL THEN NEW.completed_at := now(); END IF;
    IF NEW.started_at   IS NULL THEN NEW.started_at   := NEW.completed_at; END IF;
    IF NEW.duration_minutes = 0 THEN
        NEW.duration_minutes := GREATEST(ROUND(EXTRACT(EPOCH FROM (NEW.completed_at - NEW.started_at)) / 60)::int, 0);
    END IF;

    IF COALESCE(NULLIF(current_setting('app.skip_fare_recalc', true), ''), 'off') <> 'on' THEN
        fb := fn_calculate_fare(
                NEW.city, NEW.vehicle_type_id, NEW.distance_km, NEW.duration_minutes,
                NEW.waiting_minutes, NEW.surge_multiplier, NEW.promo_code_id, NEW.completed_at);

        NEW.base_fare       := fb.base_fare;
        NEW.distance_fare   := fb.distance_fare;
        NEW.time_fare       := fb.time_fare;
        NEW.waiting_charge  := fb.waiting_charge;
        NEW.night_surcharge := fb.night_surcharge;
        NEW.surge_amount    := fb.surge_amount;
        NEW.platform_fee    := fb.platform_fee;
        NEW.discount_amount := fb.discount_amount;
        NEW.total_fare      := fb.total_fare;

        SELECT fr.id INTO NEW.fare_rule_id
          FROM fare_rules fr
         WHERE lower(fr.city) = lower(NEW.city)
           AND fr.vehicle_type_id = NEW.vehicle_type_id
           AND fr.is_active
           AND fr.effective_from <= NEW.completed_at
           AND (fr.effective_to IS NULL OR fr.effective_to > NEW.completed_at)
         ORDER BY fr.effective_from DESC
         LIMIT 1;
    END IF;

    cb := fn_trip_commission(NEW.city, NEW.vehicle_type_id, NEW.total_fare, NEW.completed_at);
    NEW.commission_percent := cb.commission_percent;
    NEW.commission_amount  := cb.commission_amount;
    NEW.gst_on_commission  := cb.gst_on_commission;
    NEW.driver_earning     := cb.driver_earning;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_trips_30_price
    BEFORE INSERT OR UPDATE ON trips
    FOR EACH ROW EXECUTE FUNCTION fn_trips_price();

-- ---------------------------------------------------------------------------
-- Status history + denormalised counters + driver availability, in one place.
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_trips_after_change() RETURNS trigger
LANGUAGE plpgsql AS
$fn$
DECLARE
    prev trip_status := CASE WHEN TG_OP = 'UPDATE' THEN OLD.status ELSE NULL END;
BEGIN
    IF TG_OP = 'INSERT' OR prev IS DISTINCT FROM NEW.status THEN

        INSERT INTO trip_status_history (trip_id, from_status, to_status, changed_by_type, changed_by_id, location, note)
        VALUES (
            NEW.id,
            prev,
            NEW.status,
            CASE WHEN NEW.status = 'cancelled' AND NEW.cancelled_by_type IS NOT NULL
                 THEN NEW.cancelled_by_type ELSE fn_current_actor_type() END,
            CASE WHEN NEW.status = 'cancelled' AND NEW.cancelled_by_id IS NOT NULL
                 THEN NEW.cancelled_by_id ELSE fn_current_actor_id() END,
            CASE WHEN NEW.status = 'completed' THEN COALESCE(NEW.actual_drop_location, NEW.drop_location) END,
            CASE WHEN NEW.status = 'cancelled' THEN NEW.cancellation_reason END
        );

        IF NEW.driver_id IS NOT NULL THEN
            IF NEW.status IN ('accepted', 'arrived', 'in_progress') THEN
                UPDATE drivers SET availability = 'on_trip'
                 WHERE id = NEW.driver_id AND availability <> 'on_trip';
            ELSIF NEW.status IN ('completed', 'cancelled') THEN
                UPDATE drivers SET availability = 'online'
                 WHERE id = NEW.driver_id AND availability = 'on_trip';
            END IF;
        END IF;

        IF NEW.status = 'completed' THEN
            UPDATE drivers
               SET total_trips    = total_trips + 1,
                   total_earnings = total_earnings + NEW.driver_earning
             WHERE id = NEW.driver_id;

            UPDATE users SET total_trips = total_trips + 1 WHERE id = NEW.rider_id;

            IF NEW.promo_code_id IS NOT NULL AND NEW.discount_amount > 0 THEN
                UPDATE promo_codes SET times_used = times_used + 1 WHERE id = NEW.promo_code_id;
            END IF;
        END IF;

        IF NEW.ride_request_id IS NOT NULL AND NEW.status = 'accepted' THEN
            UPDATE ride_requests
               SET status = 'matched', matched_trip_id = NEW.id
             WHERE id = NEW.ride_request_id AND status = 'searching';
        END IF;
    END IF;

    RETURN NULL;
END;
$fn$;

CREATE TRIGGER trg_trips_50_after_change
    AFTER INSERT OR UPDATE ON trips
    FOR EACH ROW EXECUTE FUNCTION fn_trips_after_change();

-- =============================================================================
-- 11. Ledger triggers
-- =============================================================================

-- The only code path allowed to move a wallet balance. Locks the wallet row,
-- refuses overdrafts, and stamps balance_before/balance_after so the ledger is
-- self-verifying.
CREATE FUNCTION fn_wallet_txn_apply() RETURNS trigger
LANGUAGE plpgsql AS
$fn$
DECLARE
    w wallets%ROWTYPE;
BEGIN
    -- Check idempotency BEFORE touching the balance. ON CONFLICT DO NOTHING in
    -- the caller would discard the row but not this trigger's side effect, so a
    -- retried payment callback would move the balance twice.
    IF NEW.reference IS NOT NULL
       AND EXISTS (SELECT 1 FROM wallet_transactions WHERE reference = NEW.reference) THEN
        RAISE EXCEPTION 'SAWAARI_DUPLICATE_REFERENCE: wallet transaction % already exists', NEW.reference
            USING ERRCODE = '23505';
    END IF;

    SELECT * INTO w FROM wallets WHERE id = NEW.wallet_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SAWAARI_WALLET_NOT_FOUND: wallet % does not exist', NEW.wallet_id USING ERRCODE = '23503';
    END IF;
    IF w.is_locked THEN
        RAISE EXCEPTION 'SAWAARI_WALLET_LOCKED: wallet % is locked', NEW.wallet_id USING ERRCODE = '23514';
    END IF;

    NEW.balance_before := w.balance;
    IF NEW.type = 'credit' THEN
        NEW.balance_after := w.balance + NEW.amount;
    ELSE
        IF w.balance < NEW.amount THEN
            RAISE EXCEPTION 'SAWAARI_INSUFFICIENT_BALANCE: wallet % has % but % was debited', NEW.wallet_id, w.balance, NEW.amount
                USING ERRCODE = '23514';
        END IF;
        NEW.balance_after := w.balance - NEW.amount;
    END IF;

    UPDATE wallets SET balance = NEW.balance_after, updated_at = now() WHERE id = NEW.wallet_id;
    RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_wallet_txn_apply
    BEFORE INSERT ON wallet_transactions
    FOR EACH ROW EXECUTE FUNCTION fn_wallet_txn_apply();

-- Append-only tables: correct a mistake with a compensating row, never an UPDATE.
CREATE FUNCTION fn_reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS
$fn$
BEGIN
    RAISE EXCEPTION 'SAWAARI_APPEND_ONLY: % is append-only; % is not permitted', TG_TABLE_NAME, TG_OP
        USING ERRCODE = '0A000';
END;
$fn$;

CREATE TRIGGER trg_wallet_txn_immutable
    BEFORE UPDATE OR DELETE ON wallet_transactions
    FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

CREATE TRIGGER trg_trip_status_history_immutable
    BEFORE UPDATE OR DELETE ON trip_status_history
    FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

-- =============================================================================
-- 12. Ratings, safety
-- =============================================================================

CREATE FUNCTION fn_ratings_update_aggregates() RETURNS trigger
LANGUAGE plpgsql AS
$fn$
BEGIN
    UPDATE users
       SET rating_average = ROUND(((rating_average * rating_count) + NEW.score) / (rating_count + 1), 2),
           rating_count   = rating_count + 1
     WHERE id = NEW.ratee_user_id;

    IF NEW.role = 'rider_to_driver' AND NEW.driver_id IS NOT NULL THEN
        UPDATE drivers
           SET rating_average = ROUND(((rating_average * rating_count) + NEW.score) / (rating_count + 1), 2),
               rating_count   = rating_count + 1
         WHERE id = NEW.driver_id;
    END IF;

    RETURN NULL;
END;
$fn$;

CREATE TRIGGER trg_ratings_update_aggregates
    AFTER INSERT ON ratings
    FOR EACH ROW EXECUTE FUNCTION fn_ratings_update_aggregates();

-- An SOS must reach the ops desk even if the API process dies mid-request.
CREATE FUNCTION fn_sos_fanout() RETURNS trigger
LANGUAGE plpgsql AS
$fn$
DECLARE
    a admin_users%ROWTYPE;
BEGIN
    FOR a IN SELECT * FROM admin_users WHERE is_active AND role IN ('super_admin', 'ops_manager', 'support_agent') LOOP
        INSERT INTO notifications (recipient_type, recipient_id, channel, title, body, data, trip_id)
        VALUES ('admin', a.id, 'in_app', 'SOS raised',
                'An SOS alert was raised' || COALESCE(' on trip ' || (SELECT trip_code FROM trips WHERE id = NEW.trip_id), '') || '.',
                jsonb_build_object('sos_alert_id', NEW.id, 'trip_id', NEW.trip_id), NEW.trip_id);
    END LOOP;
    RETURN NULL;
END;
$fn$;

CREATE TRIGGER trg_sos_fanout
    AFTER INSERT ON sos_alerts
    FOR EACH ROW EXECUTE FUNCTION fn_sos_fanout();

-- =============================================================================
-- 13. Audit trail
-- =============================================================================

CREATE FUNCTION fn_audit_row() RETURNS trigger
LANGUAGE plpgsql AS
$fn$
DECLARE
    v_before jsonb;
    v_after  jsonb;
    v_cols   varchar(64)[];
    v_action audit_action;
    v_id     uuid;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_action := 'insert'; v_after := to_jsonb(NEW); v_id := NEW.id;
    ELSIF TG_OP = 'UPDATE' THEN
        v_action := 'update'; v_before := to_jsonb(OLD); v_after := to_jsonb(NEW); v_id := NEW.id;
        SELECT array_agg(e.key)::varchar(64)[] INTO v_cols
          FROM jsonb_each(v_after) AS e(key, val)
         WHERE e.key NOT IN ('updated_at')
           AND v_before -> e.key IS DISTINCT FROM e.val;
        IF v_cols IS NULL THEN
            RETURN NULL;                    -- nothing of substance changed
        END IF;
    ELSE
        v_action := 'delete'; v_before := to_jsonb(OLD); v_id := OLD.id;
    END IF;

    INSERT INTO audit_logs (actor_type, actor_id, action, entity_table, entity_id, changed_columns, before_data, after_data)
    VALUES (fn_current_actor_type(), fn_current_actor_id(), v_action, TG_TABLE_NAME, v_id, v_cols, v_before, v_after);

    RETURN NULL;
END;
$fn$;

CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON trips               FOR EACH ROW EXECUTE FUNCTION fn_audit_row();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON payments            FOR EACH ROW EXECUTE FUNCTION fn_audit_row();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON drivers             FOR EACH ROW EXECUTE FUNCTION fn_audit_row();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON vehicles            FOR EACH ROW EXECUTE FUNCTION fn_audit_row();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON fare_rules          FOR EACH ROW EXECUTE FUNCTION fn_audit_row();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON commission_settings FOR EACH ROW EXECUTE FUNCTION fn_audit_row();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON promo_codes         FOR EACH ROW EXECUTE FUNCTION fn_audit_row();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON surge_pricing       FOR EACH ROW EXECUTE FUNCTION fn_audit_row();
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON admin_users         FOR EACH ROW EXECUTE FUNCTION fn_audit_row();

-- =============================================================================
-- 14. updated_at maintenance, applied last so it never masks a real change
-- =============================================================================
DO $do$
DECLARE t record;
BEGIN
    FOR t IN
        SELECT c.table_name
          FROM information_schema.columns c
          JOIN information_schema.tables tb
            ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
         WHERE c.table_schema = 'public'
           AND c.column_name  = 'updated_at'
           AND tb.table_type  = 'BASE TABLE'
    LOOP
        EXECUTE format(
            'CREATE TRIGGER trg_zz_set_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at()',
            t.table_name);
    END LOOP;
END
$do$;

-- =============================================================================
-- 15. Reporting views used by the driver Earnings screen and ops dashboards
-- =============================================================================

CREATE VIEW v_driver_daily_earnings AS
SELECT t.driver_id,
       (t.completed_at AT TIME ZONE 'Asia/Kolkata')::date AS earning_date,
       count(*)                                            AS trips_count,
       COALESCE(sum(t.distance_km), 0)::numeric(10,2)      AS distance_km,
       COALESCE(sum(t.duration_minutes), 0)::integer       AS online_minutes,
       COALESCE(sum(t.total_fare), 0)::numeric(12,2)       AS gross_fare,
       COALESCE(sum(t.commission_amount), 0)::numeric(12,2) AS commission,
       COALESCE(sum(t.driver_earning), 0)::numeric(12,2)   AS net_earning,
       COALESCE(sum(t.total_fare) FILTER (WHERE t.payment_method = 'cash'), 0)::numeric(12,2) AS cash_collected
  FROM trips t
 WHERE t.status = 'completed'
 GROUP BY t.driver_id, (t.completed_at AT TIME ZONE 'Asia/Kolkata')::date;

CREATE VIEW v_trip_details AS
SELECT t.id,
       t.trip_code,
       t.status,
       t.city,
       t.requested_at,
       t.completed_at,
       t.distance_km,
       t.duration_minutes,
       t.total_fare,
       t.driver_earning,
       t.payment_method,
       t.payment_status,
       ru.full_name  AS rider_name,
       ru.phone      AS rider_phone,
       du.full_name  AS driver_name,
       du.phone      AS driver_phone,
       vt.code       AS vehicle_type_code,
       vt.name       AS vehicle_type_name,
       v.registration_number,
       d.rating_average AS driver_rating
  FROM trips t
  JOIN users ru        ON ru.id = t.rider_id
  JOIN vehicle_types vt ON vt.id = t.vehicle_type_id
  LEFT JOIN drivers d  ON d.id = t.driver_id
  LEFT JOIN users du   ON du.id = d.user_id
  LEFT JOIN vehicles v ON v.id = t.vehicle_id;

-- =============================================================================
-- 16. Dispatch
--
-- ride_requests describes the intent in its own columns — search_radius_metres,
-- drivers_notified, dispatch_attempts — and this is the other half: who was
-- actually asked, when, and how it ended. Waves of offers to several drivers
-- at once, first to accept wins, radius widening on each attempt.
--
-- Added by database/migrations/1735603200000_trip_offers.js. Any change here
-- needs a matching migration; migration-parity.spec.ts fails the build
-- otherwise.
-- =============================================================================

CREATE TABLE trip_offers (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id          uuid         NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    ride_request_id  uuid         REFERENCES ride_requests(id) ON DELETE SET NULL,
    driver_id        uuid         NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    vehicle_id       uuid         NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
    -- 1 for the first wave, 2 after the radius widened, and so on.
    wave             smallint     NOT NULL DEFAULT 1 CHECK (wave > 0),
    distance_metres  numeric(10,1) NOT NULL CHECK (distance_metres >= 0),
    status           offer_status NOT NULL DEFAULT 'offered',
    offered_at       timestamptz  NOT NULL DEFAULT now(),
    expires_at       timestamptz  NOT NULL,
    responded_at     timestamptz,
    created_at       timestamptz  NOT NULL DEFAULT now(),
    updated_at       timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT trip_offers_expiry_chk CHECK (expires_at > offered_at),
    -- An answered offer records when it was answered; an open one has not been.
    CONSTRAINT trip_offers_responded_chk CHECK (
        (status = 'offered' AND responded_at IS NULL)
        OR (status <> 'offered' AND responded_at IS NOT NULL)
    )
);

-- A driver is asked about one ride at a time. Two open offers would mean a
-- phone showing two cards and a driver accepting both.
CREATE UNIQUE INDEX uq_trip_offers_one_open_per_driver
    ON trip_offers (driver_id) WHERE status = 'offered';

-- And a driver is asked about a given ride only once, however many waves it
-- takes — being pestered about a fare you already declined is how drivers
-- learn to ignore the app.
CREATE UNIQUE INDEX uq_trip_offers_driver_trip ON trip_offers (trip_id, driver_id);

-- Exactly one acceptance per trip, enforced here rather than hoped for in the
-- API. Two drivers answering the same card within the same second is the
-- normal case at a station rank, not an edge case.
CREATE UNIQUE INDEX uq_trip_offers_one_accepted ON trip_offers (trip_id)
    WHERE status = 'accepted';

CREATE INDEX idx_trip_offers_open ON trip_offers (expires_at) WHERE status = 'offered';
CREATE INDEX idx_trip_offers_trip ON trip_offers (trip_id, wave);
CREATE INDEX idx_trip_offers_driver_recent ON trip_offers (driver_id, created_at DESC);

COMMENT ON TABLE trip_offers IS
    'Who was asked to take a ride, when, and how it ended. One row per driver per trip.';

CREATE FUNCTION fn_trip_offers_validate() RETURNS trigger
    LANGUAGE plpgsql AS
$fn$
DECLARE
    v_trip_status trip_status;
    v_driver_status driver_verification_status;
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT status INTO v_trip_status FROM trips WHERE id = NEW.trip_id;
        IF v_trip_status IS DISTINCT FROM 'requested' THEN
            RAISE EXCEPTION 'SAWAARI_TRIP_NOT_DISPATCHABLE: trip % is %', NEW.trip_id, v_trip_status
                USING ERRCODE = '23514';
        END IF;

        SELECT verification_status INTO v_driver_status FROM drivers WHERE id = NEW.driver_id;
        IF v_driver_status IS DISTINCT FROM 'verified' THEN
            RAISE EXCEPTION 'SAWAARI_DRIVER_NOT_VERIFIED: driver % is %', NEW.driver_id, v_driver_status
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    -- An answered offer is final. Letting a declined offer become accepted
    -- would let a driver change their mind after the ride was reassigned.
    IF OLD.status <> 'offered' AND NEW.status <> OLD.status THEN
        RAISE EXCEPTION 'SAWAARI_OFFER_ALREADY_ANSWERED: offer % is %', OLD.id, OLD.status
            USING ERRCODE = '23514';
    END IF;

    -- clock_timestamp(), not now(): now() is frozen at the start of the
    -- transaction, so a long-running transaction could accept an offer that
    -- lapsed while it was open. Expiry is a real-time question.
    IF NEW.status = 'accepted' AND NEW.expires_at < clock_timestamp() THEN
        RAISE EXCEPTION 'SAWAARI_OFFER_EXPIRED: offer % lapsed at %', OLD.id, OLD.expires_at
            USING ERRCODE = '23514';
    END IF;

    IF NEW.status <> 'offered' AND NEW.responded_at IS NULL THEN
        NEW.responded_at := now();
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_trip_offers_10_validate
    BEFORE INSERT OR UPDATE ON trip_offers
    FOR EACH ROW EXECUTE FUNCTION fn_trip_offers_validate();

CREATE TRIGGER trg_zz_set_updated_at_trip_offers
    BEFORE UPDATE ON trip_offers
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- Dispatch decisions are worth being able to reconstruct after a complaint.
CREATE TRIGGER trg_trip_offers_audit
    AFTER INSERT OR UPDATE OR DELETE ON trip_offers
    FOR EACH ROW EXECUTE FUNCTION fn_audit_row();

-- -----------------------------------------------------------------------------
-- SOS alerts: transitions, attribution and an audit trail (OPS-07)
--
-- The panic button is the record most likely to be read back months later by
-- somebody who is not a developer. So the rules live here rather than in the
-- API: an alert starts at raised, has to be picked up before it can be closed,
-- an acknowledgement records which operator made it, and closing one — above
-- all closing it as a false alarm — needs a reason in writing.
-- -----------------------------------------------------------------------------
CREATE FUNCTION fn_sos_alerts_validate() RETURNS trigger
    LANGUAGE plpgsql AS
$fn$
BEGIN
    IF TG_OP = 'INSERT' THEN
        -- An alert is raised by pressing a button. It cannot arrive already
        -- dealt with, because nobody has dealt with it.
        IF NEW.status <> 'raised' THEN
            RAISE EXCEPTION 'SAWAARI_SOS_INVALID_TRANSITION: a new alert starts at raised, not %', NEW.status
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    /*
     * Once an operator has put their name to an alert, it stays theirs.
     * Without this, acknowledging an already-acknowledged alarm is a
     * no-op status change that slips past the transition check below and
     * quietly replaces the first responder's name with the second one's —
     * losing exactly the attribution this table is audited for.
     */
    IF OLD.acknowledged_by_admin_id IS NOT NULL
       AND NEW.acknowledged_by_admin_id IS DISTINCT FROM OLD.acknowledged_by_admin_id THEN
        RAISE EXCEPTION 'SAWAARI_SOS_INVALID_TRANSITION: alert % was already picked up by another operator', OLD.id
            USING ERRCODE = '23514';
    END IF;

    IF NEW.status = OLD.status THEN
        RETURN NEW;
    END IF;

    /*
     * raised -> acknowledged -> resolved | false_alarm, and nothing else.
     * Straight from raised to closed is refused on purpose: somebody has
     * to have picked it up before they can say what it was.
     */
    IF NOT (
        (OLD.status = 'raised'       AND NEW.status = 'acknowledged')
     OR (OLD.status = 'acknowledged' AND NEW.status IN ('resolved', 'false_alarm'))
    ) THEN
        RAISE EXCEPTION 'SAWAARI_SOS_INVALID_TRANSITION: % cannot become %', OLD.status, NEW.status
            USING ERRCODE = '23514';
    END IF;

    IF NEW.status = 'acknowledged' THEN
        IF NEW.acknowledged_by_admin_id IS NULL THEN
            RAISE EXCEPTION 'SAWAARI_SOS_NO_OPERATOR: acknowledging an alert must record which operator did it'
                USING ERRCODE = '23514';
        END IF;
        NEW.acknowledged_at := COALESCE(NEW.acknowledged_at, now());
    END IF;

    IF NEW.status IN ('resolved', 'false_alarm') THEN
        -- Closing an alarm is a judgement. The judgement has to be written
        -- down, including — especially — "it was nothing".
        IF NEW.resolution_note IS NULL OR length(btrim(NEW.resolution_note)) < 10 THEN
            RAISE EXCEPTION 'SAWAARI_SOS_NO_REASON: closing an alert needs a reason of at least 10 characters'
                USING ERRCODE = '23514';
        END IF;
        NEW.resolved_at := COALESCE(NEW.resolved_at, now());
    END IF;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_sos_alerts_10_validate
    BEFORE INSERT OR UPDATE ON sos_alerts
    FOR EACH ROW EXECUTE FUNCTION fn_sos_alerts_validate();

CREATE TRIGGER trg_zz_set_updated_at_sos_alerts
    BEFORE UPDATE ON sos_alerts
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- Who acknowledged it, who closed it, and when. The reason this table is
-- audited at all.
CREATE TRIGGER trg_sos_alerts_audit
    AFTER INSERT OR UPDATE OR DELETE ON sos_alerts
    FOR EACH ROW EXECUTE FUNCTION fn_audit_row();

-- When a trip stops waiting, every open offer for it is moot. Closing them
-- here means the API cannot forget to, and a driver's phone cannot keep
-- showing a card for a ride somebody else is already on.
CREATE FUNCTION fn_trips_close_open_offers() RETURNS trigger
    LANGUAGE plpgsql AS
$fn$
BEGIN
    IF NEW.status <> 'requested' AND OLD.status = 'requested' THEN
        UPDATE trip_offers
           SET status = 'superseded', responded_at = now()
         WHERE trip_id = NEW.id
           AND status = 'offered'
           AND (NEW.driver_id IS NULL OR driver_id <> NEW.driver_id);
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_trips_60_close_offers
    AFTER UPDATE OF status ON trips
    FOR EACH ROW EXECUTE FUNCTION fn_trips_close_open_offers();

-- -----------------------------------------------------------------------------
-- 17. The driver lifecycle: suspension, transitions and vehicle ownership (OPS-06)
--
-- The console can create a driver, edit one and take one off the road, so the
-- rules that protect a rider from the consequences live here rather than in
-- the service alone:
--
--   - a driver's active vehicle must be a vehicle of theirs, and fit to drive;
--   - nobody is suspended out from under a rider who is in the car;
--   - a suspension records who made it and why, and the reason is cleared
--     when they are reinstated, so nobody carries a stale accusation;
--   - a driver who is not verified is not available, whatever the row says.
-- -----------------------------------------------------------------------------
ALTER TABLE drivers
    ADD COLUMN suspension_reason     text,
    ADD COLUMN suspended_at          timestamptz,
    ADD COLUMN suspended_by_admin_id uuid REFERENCES admin_users(id) ON DELETE SET NULL;

-- A suspended driver without a reason is a record nobody can act on.
ALTER TABLE drivers
    ADD CONSTRAINT drivers_suspended_chk CHECK (
        (verification_status = 'suspended'
         AND suspension_reason IS NOT NULL
         AND suspended_at IS NOT NULL)
        OR verification_status <> 'suspended'
    );

CREATE INDEX idx_drivers_suspended ON drivers (suspended_at DESC)
    WHERE verification_status = 'suspended' AND deleted_at IS NULL;

CREATE FUNCTION fn_drivers_validate() RETURNS trigger
    LANGUAGE plpgsql AS
$fn$
DECLARE
    v_live_trip uuid;
    v_vehicle   record;
BEGIN
    -- ---------------------------------------------------------------
    -- The active vehicle must be this driver's, and fit to drive.
    -- Checked on insert and update, because the hole is the FK itself.
    -- ---------------------------------------------------------------
    IF NEW.active_vehicle_id IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.active_vehicle_id IS DISTINCT FROM OLD.active_vehicle_id) THEN
        SELECT id, driver_id, status, deleted_at INTO v_vehicle
          FROM vehicles WHERE id = NEW.active_vehicle_id;

        IF v_vehicle.driver_id IS DISTINCT FROM NEW.id THEN
            RAISE EXCEPTION
                'SAWAARI_VEHICLE_NOT_OWNED: vehicle % does not belong to driver %',
                NEW.active_vehicle_id, NEW.id
                USING ERRCODE = '23514';
        END IF;

        IF v_vehicle.deleted_at IS NOT NULL OR v_vehicle.status <> 'active' THEN
            RAISE EXCEPTION
                'SAWAARI_VEHICLE_NOT_ACTIVE: vehicle % is %, so it cannot be the active vehicle',
                NEW.active_vehicle_id, COALESCE(v_vehicle.status::text, 'missing')
                USING ERRCODE = '23514';
        END IF;
    END IF;

    IF TG_OP = 'INSERT' THEN
        -- Nobody is born suspended. A suspension is an event — somebody
        -- decided, on a date, for a reason — and a row that arrives
        -- already suspended has none of that behind it.
        --
        -- 'verified' and 'rejected' ARE allowed here, unlike the SOS
        -- table's equivalent rule, because a driver record can legitimately
        -- be imported from somewhere that already decided. What keeps that
        -- honest is drivers_verified_chk, which refuses a verified row with
        -- no verified_at: an import still has to say when.
        IF NEW.verification_status = 'suspended' THEN
            RAISE EXCEPTION
                'SAWAARI_DRIVER_INVALID_TRANSITION: a driver cannot be created already suspended'
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    -- ---------------------------------------------------------------
    -- Going online
    -- ---------------------------------------------------------------
    IF NEW.availability = 'online' AND OLD.availability <> 'online' THEN
        IF NEW.verification_status <> 'verified' THEN
            RAISE EXCEPTION
                'SAWAARI_DRIVER_NOT_VERIFIED: a % driver cannot go online',
                NEW.verification_status
                USING ERRCODE = '23514';
        END IF;
        IF NEW.active_vehicle_id IS NULL THEN
            RAISE EXCEPTION
                'SAWAARI_DRIVER_NO_VEHICLE: driver % has no active vehicle, so there is nothing to dispatch',
                NEW.id
                USING ERRCODE = '23514';
        END IF;
    END IF;

    IF NEW.verification_status = OLD.verification_status THEN
        RETURN NEW;
    END IF;

    -- ---------------------------------------------------------------
    -- Verification transitions
    -- ---------------------------------------------------------------
    IF NOT (
        (OLD.verification_status = 'pending'
            AND NEW.verification_status IN ('documents_submitted', 'rejected'))
     OR (OLD.verification_status = 'documents_submitted'
            AND NEW.verification_status IN ('verified', 'rejected', 'pending'))
     OR (OLD.verification_status = 'rejected'
            AND NEW.verification_status IN ('documents_submitted', 'verified'))
     OR (OLD.verification_status = 'verified'
            AND NEW.verification_status = 'suspended')
     OR (OLD.verification_status = 'suspended'
            AND NEW.verification_status IN ('verified', 'rejected'))
    ) THEN
        RAISE EXCEPTION
            'SAWAARI_DRIVER_INVALID_TRANSITION: a driver cannot go from % to %',
            OLD.verification_status, NEW.verification_status
            USING ERRCODE = '23514';
    END IF;

    -- ---------------------------------------------------------------
    -- Suspension
    -- ---------------------------------------------------------------
    IF NEW.verification_status = 'suspended' THEN
        -- There is a rider in the vehicle. Taking the driver off the road
        -- now strands them mid-journey and leaves a trip nobody owns.
        -- Cancel or complete the ride first — that is a separate,
        -- deliberate act with its own record (OPS-09).
        SELECT id INTO v_live_trip
          FROM trips
         WHERE driver_id = NEW.id
           AND status IN ('accepted', 'arrived', 'in_progress')
         LIMIT 1;

        IF v_live_trip IS NOT NULL THEN
            RAISE EXCEPTION
                'SAWAARI_DRIVER_ON_TRIP: driver % is on trip %; end that ride before suspending them',
                NEW.id, v_live_trip
                USING ERRCODE = '23514';
        END IF;

        IF NEW.suspension_reason IS NULL OR length(trim(NEW.suspension_reason)) < 10 THEN
            RAISE EXCEPTION
                'SAWAARI_DRIVER_NO_REASON: suspending a driver needs a reason of at least 10 characters'
                USING ERRCODE = '23514';
        END IF;

        IF NEW.suspended_by_admin_id IS NULL THEN
            RAISE EXCEPTION
                'SAWAARI_DRIVER_NO_OPERATOR: a suspension has to record which operator made it'
                USING ERRCODE = '23514';
        END IF;

        NEW.suspended_at := COALESCE(NEW.suspended_at, clock_timestamp());
    ELSE
        -- Off the suspended list: the reason goes with it, so a reinstated
        -- driver does not carry an old accusation on their record.
        NEW.suspension_reason     := NULL;
        NEW.suspended_at          := NULL;
        NEW.suspended_by_admin_id := NULL;
    END IF;

    -- ---------------------------------------------------------------
    -- Anyone who is not verified is not available
    -- ---------------------------------------------------------------
    IF NEW.verification_status <> 'verified' AND NEW.availability <> 'offline' THEN
        -- Set rather than refuse: the operator asked to take this driver
        -- off the road, and going offline is part of what that means. A
        -- driver mid-trip was already refused above.
        NEW.availability := 'offline';
    END IF;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_drivers_10_validate
    BEFORE INSERT OR UPDATE ON drivers
    FOR EACH ROW EXECUTE FUNCTION fn_drivers_validate();

-- The same ownership hole from the vehicle's side: a vehicle cannot be
-- retired while it is the one a driver is out working in.
CREATE FUNCTION fn_vehicles_validate() RETURNS trigger
    LANGUAGE plpgsql AS
$fn$
DECLARE v_driver record;
BEGIN
    IF TG_OP = 'UPDATE'
       AND (NEW.status <> 'active' OR NEW.deleted_at IS NOT NULL)
       AND (OLD.status = 'active' AND OLD.deleted_at IS NULL) THEN
        SELECT id, availability INTO v_driver
          FROM drivers WHERE active_vehicle_id = NEW.id;

        IF v_driver.id IS NOT NULL THEN
            RAISE EXCEPTION
                'SAWAARI_VEHICLE_IN_USE: vehicle % is the active vehicle for driver %; choose another one first',
                NEW.id, v_driver.id
                USING ERRCODE = '23514';
        END IF;
    END IF;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_vehicles_10_validate
    BEFORE UPDATE ON vehicles
    FOR EACH ROW EXECUTE FUNCTION fn_vehicles_validate();
  

COMMIT;
