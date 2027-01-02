-- =============================================================================
-- Sawaari — reference data
--
--   psql -d sawaari -v ON_ERROR_STOP=1 -f database/schema.sql
--   psql -d sawaari -v ON_ERROR_STOP=1 -f database/reference_data.sql
--
-- This file is the half of the old seed that a PRODUCTION database needs. It
-- holds no people, no trips and no money: only the ride types the app offers
-- and the rules that price them. Loading it into a live database is safe and
-- expected.
--
-- Everything else — Rahul Kumar, Suresh Yadav, the demo ride, the console's
-- Sawaari@123 accounts — lives in demo_data.sql and must never be loaded into
-- production.
--
-- What belongs here, and the test for it: a row is reference data if a city
-- Sawaari has never operated in would still need it on day one, and if it
-- refers to no person. That keeps three tables here:
--
--   vehicle_types        the five ride types the app offers
--   fare_rules           how each city prices each ride type
--   commission_settings  what Sawaari keeps
--
-- Deliberately NOT here, though they look like configuration:
--
--   admin_users     a real deployment needs its own operator with its own
--                   password, not a shared demo one. Use create_admin.sql.
--   surge_pricing   every row records the admin who created it, and a surge
--   promo_codes     window or a promo code is something ops decides after
--                   launch through the console, not a fact about the world.
--
-- Fare rules and commission settings are versioned by effective_from, so
-- changing a price means inserting a new row, not editing one of these.
-- =============================================================================

BEGIN;

SET LOCAL app.actor_type = 'admin';

-- -----------------------------------------------------------------------------
-- Vehicle types
-- -----------------------------------------------------------------------------
INSERT INTO vehicle_types (id, code, name, tagline, description, icon_key, seat_capacity, display_order) VALUES
('a0000001-0000-4000-8000-000000000001', 'bike',      'Bike',      'Beat the jam',        'Single-pillion motorcycle ride. Cheapest way across town.', 'bike',   1, 1),
('a0000001-0000-4000-8000-000000000002', 'auto',      'Auto',      'Quick and easy',      'Three-wheeler auto rickshaw. Most popular across Bihar.',   'auto',   3, 2),
('a0000001-0000-4000-8000-000000000003', 'cab_mini',  'Cab Mini',  'AC hatchback',        'Air-conditioned hatchback for up to four riders.',          'car',    4, 3),
('a0000001-0000-4000-8000-000000000004', 'cab_sedan', 'Cab Sedan', 'Extra room',          'Air-conditioned sedan with a full-size boot.',              'sedan',  4, 4),
('a0000001-0000-4000-8000-000000000005', 'suv',       'SUV',       'For the whole group', 'Six-seat SUV for families and outstation runs.',            'suv',    6, 5);

-- -----------------------------------------------------------------------------
-- Fare rules
--   Patna / Auto is the rule that produces the ₹90 demo fare:
--     ₹40 base (first 1 km) + 2.0 km × ₹16 + 12 min × ₹1.50 = ₹90
-- -----------------------------------------------------------------------------
INSERT INTO fare_rules (id, city, vehicle_type_id, base_fare, base_distance_km, per_km_rate, per_minute_rate, minimum_fare,
                        waiting_charge_per_minute, free_waiting_minutes, night_surcharge_percent, night_start_time, night_end_time,
                        platform_fee, cancellation_fee, cancellation_grace_seconds) VALUES
-- Patna
('e0000001-0000-4000-8000-000000000001', 'Patna', 'a0000001-0000-4000-8000-000000000001', 25.00, 1.00,  8.00, 1.00, 25.00, 1.00, 3, 10.00, '23:00', '05:00', 0.00, 15.00, 120),
('e0000001-0000-4000-8000-000000000002', 'Patna', 'a0000001-0000-4000-8000-000000000002', 40.00, 1.00, 16.00, 1.50, 40.00, 1.00, 3, 10.00, '23:00', '05:00', 0.00, 20.00, 120),
('e0000001-0000-4000-8000-000000000003', 'Patna', 'a0000001-0000-4000-8000-000000000003', 60.00, 2.00, 14.00, 1.50, 70.00, 2.00, 3, 15.00, '23:00', '05:00', 5.00, 30.00, 120),
('e0000001-0000-4000-8000-000000000004', 'Patna', 'a0000001-0000-4000-8000-000000000004', 80.00, 2.00, 17.00, 2.00, 95.00, 2.00, 3, 15.00, '23:00', '05:00', 5.00, 40.00, 120),
('e0000001-0000-4000-8000-000000000005', 'Patna', 'a0000001-0000-4000-8000-000000000005',110.00, 2.00, 21.00, 2.50,130.00, 3.00, 3, 15.00, '23:00', '05:00', 5.00, 50.00, 120),
-- Gaya
('e0000001-0000-4000-8000-000000000011', 'Gaya',  'a0000001-0000-4000-8000-000000000001', 22.00, 1.00,  7.50, 1.00, 22.00, 1.00, 3, 10.00, '23:00', '05:00', 0.00, 15.00, 120),
('e0000001-0000-4000-8000-000000000012', 'Gaya',  'a0000001-0000-4000-8000-000000000002', 35.00, 1.00, 14.00, 1.50, 35.00, 1.00, 3, 10.00, '23:00', '05:00', 0.00, 20.00, 120),
('e0000001-0000-4000-8000-000000000013', 'Gaya',  'a0000001-0000-4000-8000-000000000003', 55.00, 2.00, 13.00, 1.50, 65.00, 2.00, 3, 15.00, '23:00', '05:00', 5.00, 30.00, 120),
-- Muzaffarpur
('e0000001-0000-4000-8000-000000000021', 'Muzaffarpur', 'a0000001-0000-4000-8000-000000000001', 22.00, 1.00,  7.50, 1.00, 22.00, 1.00, 3, 10.00, '23:00', '05:00', 0.00, 15.00, 120),
('e0000001-0000-4000-8000-000000000022', 'Muzaffarpur', 'a0000001-0000-4000-8000-000000000002', 35.00, 1.00, 14.00, 1.50, 35.00, 1.00, 3, 10.00, '23:00', '05:00', 0.00, 20.00, 120),
('e0000001-0000-4000-8000-000000000024', 'Muzaffarpur', 'a0000001-0000-4000-8000-000000000004', 75.00, 2.00, 16.00, 2.00, 90.00, 2.00, 3, 15.00, '23:00', '05:00', 5.00, 40.00, 120);

-- effective_from defaults to now(); backdate it so trips seeded earlier today
-- (and any historical trip) fall inside the rule's validity window.
UPDATE fare_rules SET effective_from = now() - interval '2 years';
-- -----------------------------------------------------------------------------
-- Commission — flat 15% platform commission, 18% GST on that commission.
-- 15% of ₹90 = ₹13.50, so the driver keeps ₹76.50.
-- -----------------------------------------------------------------------------
INSERT INTO commission_settings (id, city, vehicle_type_id, commission_percent, min_commission, max_commission, gst_percent) VALUES
('f0000001-0000-4000-8000-000000000001', NULL, NULL, 15.00, 0.00, NULL, 18.00),
-- Bikes carry a lower cut to keep short hops worth a driver's time.
('f0000001-0000-4000-8000-000000000002', NULL, 'a0000001-0000-4000-8000-000000000001', 10.00, 0.00, NULL, 18.00);

UPDATE commission_settings SET effective_from = now() - interval '2 years';

COMMIT;

-- =============================================================================
-- Assertion. Without people or trips there is no fare to check, so this checks
-- the thing the fare depends on: that Patna's auto rule is still the one that
-- produces the ₹90 demo ride. If it stops being, every fixture, every test and
-- the mockup are all describing a price the database no longer charges.
-- =============================================================================
DO $verify$
DECLARE
    v_total numeric;
    v_types integer;
BEGIN
    SELECT count(*) INTO v_types FROM vehicle_types WHERE is_active;
    IF v_types < 1 THEN
        RAISE EXCEPTION 'REFERENCE CHECK FAILED: no active vehicle types';
    END IF;

    /*
     * 3.0 km, 12 minutes, no waiting, no surge, no promo: the canonical ride.
     *
     * Priced at midday rather than now() on purpose. The night surcharge runs
     * 23:00-05:00 IST, so asking "now" would make this assertion — and so the
     * whole load — fail for anyone loading the database late at night, which
     * is a fine time to be setting up a database.
     */
    SELECT total_fare INTO v_total
      FROM fn_calculate_fare(
             p_city             => 'Patna',
             p_vehicle_type_id  => 'a0000001-0000-4000-8000-000000000002',
             p_distance_km      => 3.0,
             p_duration_minutes => 12,
             p_waiting_minutes  => 0,
             p_surge_multiplier => 1.00,
             p_promo_code_id    => NULL,
             p_at               => (CURRENT_DATE + time '12:00') AT TIME ZONE 'Asia/Kolkata'
           );

    IF v_total IS NULL THEN
        RAISE EXCEPTION 'REFERENCE CHECK FAILED: no fare rule matched Patna / auto';
    END IF;
    IF v_total <> 90.00 THEN
        RAISE EXCEPTION 'REFERENCE CHECK FAILED: canonical Patna auto ride should price at ₹90.00, got ₹%', v_total;
    END IF;

    RAISE NOTICE 'Reference data loaded: % ride types, Patna auto 3km/12min prices at ₹%.', v_types, v_total;
END
$verify$;
