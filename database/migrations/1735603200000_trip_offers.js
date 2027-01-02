/* eslint-disable */
/**
 * Dispatch (DSP-01).
 *
 * Until now a trip sat in 'requested' and any driver who knew its id could
 * accept it. That is not dispatch, it is a free-for-all — nothing decided who
 * was asked, nothing timed out, and a rider with no driver nearby waited
 * forever.
 *
 * `ride_requests` already described the intended design in its columns:
 * `search_radius_metres`, `drivers_notified` (plural) and `dispatch_attempts`.
 * This table is the missing half — who was asked, when, and how it ended.
 *
 * The same change is mirrored in database/schema.sql;
 * backend/test/migration-parity.spec.ts fails the build if the two drift.
 */

exports.shorthands = undefined;

/**
 * Already applied if the table is there — the same guard the baseline uses,
 * and for the same reason. A developer who set their database up from
 * schema.sql has trip_offers already, because schema.sql is the current
 * definition and carries every migration that has landed. Without this, their
 * first `npm run db:migrate` would stop here on "relation already exists",
 * which looks like a broken migration rather than a database that is simply
 * ahead of the history.
 */
const ALREADY_APPLIED = `SELECT to_regclass('public.trip_offers') IS NOT NULL AS present`;

exports.up = async (pgm) => {
  const { rows } = await pgm.db.query(ALREADY_APPLIED);
  if (rows[0] && rows[0].present) {
    console.log('  trip_offers: already present — recorded as applied, DDL not re-run');
    return;
  }

  pgm.sql(`
    CREATE TYPE offer_status AS ENUM ('offered', 'accepted', 'declined', 'expired', 'superseded');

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

    -- And a driver is asked about a given ride only once, however many waves
    -- it takes — being pestered about a fare you already declined is how
    -- drivers learn to ignore the app.
    CREATE UNIQUE INDEX uq_trip_offers_driver_trip ON trip_offers (trip_id, driver_id);

    CREATE INDEX idx_trip_offers_open ON trip_offers (expires_at) WHERE status = 'offered';
    CREATE INDEX idx_trip_offers_trip ON trip_offers (trip_id, wave);
    CREATE INDEX idx_trip_offers_driver_recent ON trip_offers (driver_id, created_at DESC);

    COMMENT ON TABLE trip_offers IS
        'Who was asked to take a ride, when, and how it ended. One row per driver per trip.';

    -- -----------------------------------------------------------------------
    -- Exactly one acceptance per trip, enforced here rather than hoped for in
    -- the API. Two drivers answering the same card within the same second is
    -- the normal case at a station rank, not an edge case.
    -- -----------------------------------------------------------------------
    CREATE UNIQUE INDEX uq_trip_offers_one_accepted ON trip_offers (trip_id)
        WHERE status = 'accepted';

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

    -- -----------------------------------------------------------------------
    -- When a trip stops waiting, every open offer for it is moot. Closing them
    -- here means the API cannot forget to, and a driver's phone cannot keep
    -- showing a card for a ride somebody else is already on.
    -- -----------------------------------------------------------------------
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
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TRIGGER IF EXISTS trg_trips_60_close_offers ON trips;
    DROP FUNCTION IF EXISTS fn_trips_close_open_offers();
    DROP TABLE IF EXISTS trip_offers;
    DROP FUNCTION IF EXISTS fn_trip_offers_validate();
    DROP TYPE IF EXISTS offer_status;
  `);
};
