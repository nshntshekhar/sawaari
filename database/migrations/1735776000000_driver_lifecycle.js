/* eslint-disable */
/**
 * The driver lifecycle: suspension, transitions and vehicle ownership (OPS-06).
 *
 * Until now the console could only read drivers and decide verification, and
 * the rules behind even that lived in AdminDriversService alone. OPS-06 lets
 * an operator create a driver, edit one and take one off the road, which puts
 * four real holes in reach:
 *
 *   - `active_vehicle_id` is a plain FK to `vehicles`. Nothing says the
 *     vehicle belongs to *that* driver. Point it at somebody else's auto and
 *     `fn_nearby_drivers` will happily dispatch the wrong vehicle to a rider,
 *     with the wrong number plate shown on their phone.
 *   - Nothing stops a driver being suspended mid-ride. The rider is sitting in
 *     the vehicle; `fn_nearby_drivers` drops the driver, the trip keeps going,
 *     and the console shows a suspended driver on an active trip.
 *   - A suspended or rejected driver could stay `online`. `fn_nearby_drivers`
 *     filters them out, so they would be offered nothing while the console
 *     showed them as available — a lie that reads as a dispatch bug.
 *   - There was nowhere to record *why* somebody was suspended.
 *
 * That last one is why this migration adds columns rather than reusing
 * `rejection_reason`. A rejection says "your papers were wrong when you
 * signed up" and the driver is shown it; a suspension says "you are off the
 * road as of now" and may be the subject of a complaint months later. Sharing
 * one column means reinstating a driver either leaves a stale accusation on
 * their record or erases the reason they were rejected. They are kept apart,
 * the same way `verified_at` / `verified_by_admin_id` already are.
 *
 * Verification transitions are included because OPS-06 is the first thing
 * that can move a driver backwards. The same change is mirrored in
 * database/schema.sql; backend/test/migration-parity.spec.ts fails the build
 * if the two drift.
 */

exports.shorthands = undefined;

/**
 * Already applied if the suspension column is there — the same guard the other
 * migrations use, so a database built from schema.sql (which carries every
 * migration that has landed) adopts the history instead of stopping here.
 */
const ALREADY_APPLIED = `
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name   = 'drivers'
       AND column_name  = 'suspension_reason'
  ) AS present
`;

exports.up = async (pgm) => {
  const { rows } = await pgm.db.query(ALREADY_APPLIED);
  if (rows[0] && rows[0].present) {
    console.log('  driver_lifecycle: already present — recorded as applied, DDL not re-run');
    return;
  }

  pgm.sql(`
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
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TRIGGER IF EXISTS trg_vehicles_10_validate ON vehicles;
    DROP FUNCTION IF EXISTS fn_vehicles_validate();
    DROP TRIGGER IF EXISTS trg_drivers_10_validate ON drivers;
    DROP FUNCTION IF EXISTS fn_drivers_validate();
    DROP INDEX IF EXISTS idx_drivers_suspended;
    ALTER TABLE drivers DROP CONSTRAINT IF EXISTS drivers_suspended_chk;
    ALTER TABLE drivers
        DROP COLUMN IF EXISTS suspended_by_admin_id,
        DROP COLUMN IF EXISTS suspended_at,
        DROP COLUMN IF EXISTS suspension_reason;
  `);
};
