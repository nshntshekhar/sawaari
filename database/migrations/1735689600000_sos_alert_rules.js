/* eslint-disable */
/**
 * SOS alerts: transitions, attribution and an audit trail (OPS-07).
 *
 * sos_alerts was the one table an operator writes to that the database did not
 * police. trips, drivers, vehicles, fare_rules, promo_codes, surge_pricing and
 * admin_users are all audited; trip_offers validates its own transitions. The
 * panic button had none of it:
 *
 *   - nothing stopped 'resolved' going back to 'raised', or a 'raised' alert
 *     jumping straight to 'resolved' with nobody having looked at it;
 *   - acknowledged_by_admin_id could be left null, so "somebody acknowledged
 *     this" was recorded without the somebody;
 *   - an alert could be closed as a false alarm with no reason given;
 *   - updated_at never moved, despite the column being there;
 *   - and none of it was audited, so if a genuine alarm were closed as a false
 *     one, there was no record of who closed it.
 *
 * That last point is why this is a migration and not a service-layer rule. An
 * SOS is the record most likely to be read back months later by somebody who
 * is not a developer, possibly in an inquiry, and "the API was supposed to
 * write that" is not an answer. The same change is mirrored in
 * database/schema.sql; backend/test/migration-parity.spec.ts fails the build
 * if the two drift.
 */

exports.shorthands = undefined;

/**
 * Already applied if the validate function is there — the same guard the other
 * migrations use, so a database built from schema.sql (which carries every
 * migration that has landed) adopts the history instead of stopping here.
 */
const ALREADY_APPLIED = `SELECT to_regproc('public.fn_sos_alerts_validate') IS NOT NULL AS present`;

exports.up = async (pgm) => {
  const { rows } = await pgm.db.query(ALREADY_APPLIED);
  if (rows[0] && rows[0].present) {
    console.log('  sos_alert_rules: already present — recorded as applied, DDL not re-run');
    return;
  }

  pgm.sql(`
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
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TRIGGER IF EXISTS trg_sos_alerts_audit ON sos_alerts;
    DROP TRIGGER IF EXISTS trg_zz_set_updated_at_sos_alerts ON sos_alerts;
    DROP TRIGGER IF EXISTS trg_sos_alerts_10_validate ON sos_alerts;
    DROP FUNCTION IF EXISTS fn_sos_alerts_validate();
  `);
};
