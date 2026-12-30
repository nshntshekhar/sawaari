-- =============================================================================
-- Sawaari — seed data
--
--   psql -d sawaari -f schema.sql
--   psql -d sawaari -f seed_data.sql
--
-- Every id below is a fixed, readable UUID so the same rows can be referenced by
-- the JSON fixtures in mobile/src/services/mock and backend/src/**/fixtures.
-- The canonical demo ride is:
--
--   Rahul Kumar  ->  Suresh Yadav  (Auto, BR01PA1234, rating 5.0)
--   Gandhi Maidan -> Patna Junction, 3.0 km, 12 min, OTP 3457
--   ₹40 base + ₹32 distance + ₹18 time = ₹90 fare, 15% commission -> ₹76.50 driver earning
--
-- The fare and the driver earning are NOT written by this file. They are
-- computed by trg_trips_30_price when the trip row lands with status
-- 'completed'. If the numbers below stop coming out at ₹90 / ₹76.50, the
-- pricing rules changed — that is the point of asserting them here.
--
-- Timestamps are relative to now() so the driver Earnings screen always has a
-- populated "today".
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
-- Back-office accounts (password for all demo accounts: Sawaari@123)
-- -----------------------------------------------------------------------------
INSERT INTO admin_users (id, full_name, email, phone, password_hash, role, city_scope) VALUES
('20000001-0000-4000-8000-000000000001', 'Amit Ranjan',   'amit.ranjan@sawaari.in',   '+919431000001', crypt('Sawaari@123', gen_salt('bf')), 'super_admin',   NULL),
('20000001-0000-4000-8000-000000000002', 'Kavita Sharma', 'kavita.sharma@sawaari.in', '+919431000002', crypt('Sawaari@123', gen_salt('bf')), 'ops_manager',   ARRAY['Patna']),
('20000001-0000-4000-8000-000000000003', 'Deepak Kumar',  'deepak.kumar@sawaari.in',  '+919431000003', crypt('Sawaari@123', gen_salt('bf')), 'support_agent', ARRAY['Patna','Gaya','Muzaffarpur']),
('20000001-0000-4000-8000-000000000004', 'Neha Verma',    'neha.verma@sawaari.in',    '+919431000004', crypt('Sawaari@123', gen_salt('bf')), 'finance',       NULL),
('20000001-0000-4000-8000-000000000005', 'Rakesh Prasad', 'rakesh.prasad@sawaari.in', '+919431000005', crypt('Sawaari@123', gen_salt('bf')), 'read_only',     ARRAY['Patna']);

-- -----------------------------------------------------------------------------
-- People
--   b…0001-0009  riders
--   b…0010-0019  driver logins
-- -----------------------------------------------------------------------------
INSERT INTO users (id, full_name, phone, email, password_hash, preferred_language, city, home_address, home_location, work_address, work_location, default_payment_method, referral_code, phone_verified_at) VALUES
('b0000001-0000-4000-8000-000000000001', 'Rahul Kumar',   '+919431012345', 'rahul.kumar@example.com', crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Patna',
    'Flat 3B, Ashiana Nagar, Patna', ST_SetSRID(ST_MakePoint(85.1145, 25.6303), 4326)::geography,
    'Biscomaun Bhawan, Gandhi Maidan, Patna', ST_SetSRID(ST_MakePoint(85.1445, 25.6127), 4326)::geography,
    'cash', 'RAHUL2024', now() - interval '400 days'),
('b0000001-0000-4000-8000-000000000002', 'Priya Singh',   '+918294567123', 'priya.singh@example.com', crypt('Sawaari@123', gen_salt('bf')), 'en', 'Patna',
    'Road 4, Rajendra Nagar, Patna', ST_SetSRID(ST_MakePoint(85.1580, 25.6060), 4326)::geography,
    NULL, NULL, 'upi', 'PRIYA2024', now() - interval '210 days'),
('b0000001-0000-4000-8000-000000000003', 'Anjali Verma',  '+917739812004', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Patna',
    'Boring Road, Patna', ST_SetSRID(ST_MakePoint(85.1120, 25.6197), 4326)::geography,
    NULL, NULL, 'wallet', 'ANJALI24', now() - interval '95 days'),
('b0000001-0000-4000-8000-000000000004', 'Vikash Ranjan', '+916201445566', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Gaya',
    'Ramna Road, Gaya', ST_SetSRID(ST_MakePoint(85.0002, 24.7955), 4326)::geography,
    NULL, NULL, 'cash', 'VIKASH24', now() - interval '60 days'),
('b0000001-0000-4000-8000-000000000006', 'Manish Kumar',  '+917488223344', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Patna',
    'Kurji More, Patna', ST_SetSRID(ST_MakePoint(85.1015, 25.6265), 4326)::geography,
    NULL, NULL, 'cash', 'MANISH24', now() - interval '12 days'),
('b0000001-0000-4000-8000-000000000005', 'Sunita Devi',   '+919162778899', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Muzaffarpur',
    'Kalambagh Road, Muzaffarpur', ST_SetSRID(ST_MakePoint(85.3910, 26.1197), 4326)::geography,
    NULL, NULL, 'cash', 'SUNITA24', now() - interval '30 days'),

('b0000001-0000-4000-8000-000000000010', 'Suresh Yadav',      '+919835501234', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Patna', 'Kankarbagh, Patna', ST_SetSRID(ST_MakePoint(85.1600, 25.5867), 4326)::geography, NULL, NULL, 'cash', 'SURESH24', now() - interval '300 days'),
('b0000001-0000-4000-8000-000000000011', 'Mohammad Irfan',    '+919973302211', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Patna', 'Phulwari Sharif, Patna', ST_SetSRID(ST_MakePoint(85.0850, 25.5820), 4326)::geography, NULL, NULL, 'cash', 'IRFAN024', now() - interval '250 days'),
('b0000001-0000-4000-8000-000000000012', 'Ramesh Paswan',     '+918521440077', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Patna', 'Danapur, Patna', ST_SetSRID(ST_MakePoint(85.0470, 25.6350), 4326)::geography, NULL, NULL, 'cash', 'RAMESH24', now() - interval '180 days'),
('b0000001-0000-4000-8000-000000000013', 'Manoj Sahni',       '+917004556677', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Gaya',  'Delha, Gaya', ST_SetSRID(ST_MakePoint(84.9950, 24.7880), 4326)::geography, NULL, NULL, 'cash', 'MANOJ024', now() - interval '120 days'),
('b0000001-0000-4000-8000-000000000014', 'Birendra Thakur',   '+916206889900', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Muzaffarpur', 'Motijheel, Muzaffarpur', ST_SetSRID(ST_MakePoint(85.3860, 26.1230), 4326)::geography, NULL, NULL, 'cash', 'BIREN024', now() - interval '75 days'),

--   b…0015-0018  drivers who have applied but not been verified, so the
--                operations console's verification queue has a real spread:
--                one clean application, one with an expired document, one
--                still incomplete, and one already turned down.
('b0000001-0000-4000-8000-000000000015', 'Santosh Mahto',     '+919304112233', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Patna', 'Khagaul Road, Danapur, Patna', ST_SetSRID(ST_MakePoint(85.0520, 25.6290), 4326)::geography, NULL, NULL, 'cash', 'SANTOSH1', now() - interval '6 days'),
('b0000001-0000-4000-8000-000000000016', 'Rekha Kumari',      '+917631889022', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Gaya',  'Chandauti, Gaya', ST_SetSRID(ST_MakePoint(84.9890, 24.7770), 4326)::geography, NULL, NULL, 'cash', 'REKHA001', now() - interval '4 days'),
('b0000001-0000-4000-8000-000000000017', 'Imran Ansari',      '+918294660155', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Muzaffarpur', 'Brahmpura, Muzaffarpur', ST_SetSRID(ST_MakePoint(85.3790, 26.1310), 4326)::geography, NULL, NULL, 'cash', 'IMRAN001', now() - interval '2 days'),
('b0000001-0000-4000-8000-000000000018', 'Dinesh Ram',        '+919472005588', NULL, crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Patna', 'Bahadurpur, Patna', ST_SetSRID(ST_MakePoint(85.1680, 25.6075), 4326)::geography, NULL, NULL, 'cash', 'DINESH01', now() - interval '21 days'),
-- Two more verified auto drivers for Patna. One free auto in the whole city
-- made dispatch untestable and the demo misleading: a wave is meant to go to
-- three drivers at once, and the second rider to book must not collide with
-- the first. Placed at different distances from Gandhi Maidan so the wave
-- arrives in a believable nearest-first order.
('b0000001-0000-4000-8000-000000000019', 'Chandan Paswan', '+919431012360', 'chandan.paswan@example.com', crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Patna',
    'Rajendra Nagar, Patna', ST_SetSRID(ST_MakePoint(85.1560, 25.6090), 4326)::geography,
    NULL, NULL,
    'cash', 'CHANDAN19', now() - interval '210 days'),
('b0000001-0000-4000-8000-000000000020', 'Sunita Devi',    '+919431012361', 'sunita.devi@example.com',    crypt('Sawaari@123', gen_salt('bf')), 'hi', 'Patna',
    'Boring Road, Patna', ST_SetSRID(ST_MakePoint(85.1210, 25.6180), 4326)::geography,
    NULL, NULL,
    'upi', 'SUNITA20', now() - interval '150 days');

-- -----------------------------------------------------------------------------
-- Drivers
-- -----------------------------------------------------------------------------
INSERT INTO drivers (id, user_id, license_number, license_expiry, aadhaar_last4, aadhaar_verified, date_of_birth,
                     address_line, city, district, pincode, verification_status, verified_at, verified_by_admin_id,
                     availability, current_location, current_bearing, location_updated_at,
                     total_earnings, acceptance_rate, cancellation_rate, upi_id, bank_account_name, bank_account_last4, bank_ifsc, onboarded_at) VALUES
('c0000001-0000-4000-8000-000000000001', 'b0000001-0000-4000-8000-000000000010', 'BR01 20180001234', '2029-04-30', '4821', true, '1986-07-14',
    'Hanuman Nagar, Kankarbagh, Patna', 'Patna', 'Patna', '800020', 'verified', now() - interval '295 days', '20000001-0000-4000-8000-000000000002',
    'online', ST_SetSRID(ST_MakePoint(85.1410, 25.6150), 4326)::geography, 145.00, now() - interval '20 seconds',
    0, 96.40, 2.10, 'sureshyadav@ybl', 'Suresh Yadav', '7712', 'SBIN0000123', now() - interval '295 days'),
('c0000001-0000-4000-8000-000000000002', 'b0000001-0000-4000-8000-000000000011', 'BR01 20190005567', '2028-11-15', '9034', true, '1990-02-03',
    'Phulwari Sharif, Patna', 'Patna', 'Patna', '801505', 'verified', now() - interval '240 days', '20000001-0000-4000-8000-000000000002',
    'on_trip', ST_SetSRID(ST_MakePoint(85.1050, 25.6120), 4326)::geography, 220.00, now() - interval '15 seconds',
    0, 91.20, 4.30, 'irfan90@okaxis', 'Mohammad Irfan', '4409', 'PUNB0233400', now() - interval '240 days'),
('c0000001-0000-4000-8000-000000000003', 'b0000001-0000-4000-8000-000000000012', 'BR01 20170009911', '2027-08-20', '1176', true, '1983-12-11',
    'Saguna More, Danapur, Patna', 'Patna', 'Patna', '801503', 'verified', now() - interval '175 days', '20000001-0000-4000-8000-000000000002',
    'online', ST_SetSRID(ST_MakePoint(85.0500, 25.6330), 4326)::geography, 10.00, now() - interval '45 seconds',
    0, 88.70, 6.80, 'rameshp@ibl', 'Ramesh Paswan', '5580', 'BARB0DANAPU', now() - interval '175 days'),
('c0000001-0000-4000-8000-000000000004', 'b0000001-0000-4000-8000-000000000013', 'BR02 20200003344', '2030-01-31', '6620', true, '1992-05-22',
    'Delha, Gaya', 'Gaya', 'Gaya', '823001', 'verified', now() - interval '115 days', '20000001-0000-4000-8000-000000000003',
    -- Driving to a pickup (SWR-GAY001), so his position is current. The
    -- trip insert below flips availability to on_trip via the trigger.
    'online', ST_SetSRID(ST_MakePoint(84.9971, 24.7918), 4326)::geography, 42.00, now() - interval '25 seconds',
    0, 93.10, 3.40, 'manojsahni@ybl', 'Manoj Sahni', '2231', 'CNRB0001788', now() - interval '115 days'),
('c0000001-0000-4000-8000-000000000005', 'b0000001-0000-4000-8000-000000000014', 'BR06 20210007788', '2031-06-30', '3390', true, '1988-09-09',
    'Motijheel, Muzaffarpur', 'Muzaffarpur', 'Muzaffarpur', '842001', 'verified', now() - interval '70 days', '20000001-0000-4000-8000-000000000003',
    'online', ST_SetSRID(ST_MakePoint(85.3880, 26.1210), 4326)::geography, 300.00, now() - interval '90 seconds',
    0, 90.00, 5.00, 'birendra@okhdfcbank', 'Birendra Thakur', '8845', 'HDFC0001234', now() - interval '70 days'),

-- -----------------------------------------------------------------------------
-- Applicants. Expiry dates are relative to CURRENT_DATE on purpose: a seed
-- with hard-coded dates quietly turns every document expired a year from now,
-- and the verification queue would then be showing a bug rather than a
-- scenario. Nobody here is verified, so verified_at and verified_by are null
-- and drivers_verified_chk is satisfied.
-- -----------------------------------------------------------------------------
-- Clean application: everything present and in date. The approve path.
('c0000001-0000-4000-8000-000000000006', 'b0000001-0000-4000-8000-000000000015', 'BR01 20220004455', CURRENT_DATE + 1200, '7714', true, '1994-03-18',
    'Khagaul Road, Danapur, Patna', 'Patna', 'Patna', '801503', 'documents_submitted', NULL, NULL,
    'offline', NULL, NULL, NULL,
    0, 100.00, 0.00, 'santoshm@ybl', 'Santosh Mahto', '3307', 'SBIN0004411', NULL),
-- Insurance lapsed eighteen days ago, PUC due in three weeks. Approval must be refused.
('c0000001-0000-4000-8000-000000000007', 'b0000001-0000-4000-8000-000000000016', 'BR02 20210008822', CURRENT_DATE + 900, '2258', true, '1991-11-02',
    'Chandauti, Gaya', 'Gaya', 'Gaya', '823002', 'documents_submitted', NULL, NULL,
    'offline', NULL, NULL, NULL,
    0, 100.00, 0.00, 'rekhak@okicici', 'Rekha Kumari', '9912', 'ICIC0001234', NULL),
-- Half-finished: no Aadhaar captured, no vehicle registered yet.
('c0000001-0000-4000-8000-000000000008', 'b0000001-0000-4000-8000-000000000017', 'BR06 20230001199', CURRENT_DATE + 1500, NULL, false, '1998-06-27',
    'Brahmpura, Muzaffarpur', 'Muzaffarpur', 'Muzaffarpur', '842003', 'pending', NULL, NULL,
    'offline', NULL, NULL, NULL,
    0, 100.00, 0.00, NULL, NULL, NULL, NULL, NULL),
-- Already turned down, so the rejected state has something behind it.
('c0000001-0000-4000-8000-000000000009', 'b0000001-0000-4000-8000-000000000018', 'BR01 20190003366', CURRENT_DATE - 40, '4480', false, '1987-01-09',
    'Bahadurpur, Patna', 'Patna', 'Patna', '800026', 'rejected', NULL, NULL,
    'offline', NULL, NULL, NULL,
    0, 100.00, 0.00, NULL, NULL, NULL, NULL, NULL),
-- Chandan and Sunita: verified, online, and free. Between them and Suresh a
-- wave can reach the full three drivers.
('c0000001-0000-4000-8000-000000000010', 'b0000001-0000-4000-8000-000000000019', 'BR01 20190004412', '2030-06-30', '7745', true, '1990-02-11',
    'Rajendra Nagar, Patna', 'Patna', 'Patna', '800016', 'verified', now() - interval '205 days', '20000001-0000-4000-8000-000000000002',
    'online', ST_SetSRID(ST_MakePoint(85.1462, 25.6141), 4326)::geography, 210.00, now() - interval '35 seconds',
    64200.00, 91.50, 3.20, 'chandan19@ybl', 'Chandan Paswan', '6610', 'SBIN0001234', now() - interval '205 days'),
('c0000001-0000-4000-8000-000000000011', 'b0000001-0000-4000-8000-000000000020', 'BR01 20200005590', '2031-01-31', '3390', true, '1993-11-02',
    'Boring Road, Patna', 'Patna', 'Patna', '800001', 'verified', now() - interval '145 days', '20000001-0000-4000-8000-000000000002',
    'online', ST_SetSRID(ST_MakePoint(85.1398, 25.6172), 4326)::geography,  75.00, now() - interval '50 seconds',
    38750.00, 88.00, 4.10, 'sunita20@okaxis', 'Sunita Devi',   '2284', 'PUNB0004567', now() - interval '145 days');

UPDATE drivers
   SET rejection_reason = 'Driving licence expired on ' || to_char(license_expiry, 'DD Mon YYYY')
                          || '. Renew it and re-apply with the new licence.'
 WHERE id = 'c0000001-0000-4000-8000-000000000009';

-- drivers.created_at defaults to now(), so without this every applicant looks
-- as though they applied the moment the seed was loaded and the queue's
-- "oldest first" ordering says nothing. Spread them out instead.
UPDATE drivers SET created_at = now() - interval '6 days'  WHERE id = 'c0000001-0000-4000-8000-000000000006';
UPDATE drivers SET created_at = now() - interval '11 days' WHERE id = 'c0000001-0000-4000-8000-000000000007';
UPDATE drivers SET created_at = now() - interval '2 days'  WHERE id = 'c0000001-0000-4000-8000-000000000008';
UPDATE drivers SET created_at = now() - interval '21 days' WHERE id = 'c0000001-0000-4000-8000-000000000009';


-- -----------------------------------------------------------------------------
-- Vehicles
-- -----------------------------------------------------------------------------
INSERT INTO vehicles (id, driver_id, vehicle_type_id, registration_number, make, model, colour, manufacture_year,
                      rc_number, rc_expiry, insurance_policy_number, insurance_expiry, permit_number, permit_expiry, fitness_expiry, puc_expiry, status) VALUES
('d0000001-0000-4000-8000-000000000001', 'c0000001-0000-4000-8000-000000000001', 'a0000001-0000-4000-8000-000000000002', 'BR01PA1234', 'Bajaj',  'RE Compact',  'Yellow-Green', 2021, 'RC-BR01-334455', '2036-03-31', 'IC-99881122', '2027-03-31', 'PMT-PAT-4471', '2027-03-31', '2027-03-31', '2027-03-31', 'active'),
('d0000001-0000-4000-8000-000000000002', 'c0000001-0000-4000-8000-000000000002', 'a0000001-0000-4000-8000-000000000003', 'BR01CX8890', 'Maruti', 'Swift Dzire', 'White',        2020, 'RC-BR01-778899', '2035-07-31', 'IC-55447733', '2027-01-31', 'PMT-PAT-9903', '2027-01-31', '2027-01-31', '2027-01-31', 'active'),
('d0000001-0000-4000-8000-000000000003', 'c0000001-0000-4000-8000-000000000003', 'a0000001-0000-4000-8000-000000000001', 'BR01BK4477', 'Hero',   'Splendor+',   'Black',        2022, 'RC-BR01-112233', '2037-05-31', 'IC-11220099', '2027-05-31', NULL, NULL, '2027-05-31', '2027-05-31', 'active'),
('d0000001-0000-4000-8000-000000000004', 'c0000001-0000-4000-8000-000000000004', 'a0000001-0000-4000-8000-000000000002', 'BR02PA7712', 'Piaggio','Ape City',    'Yellow-Green', 2019, 'RC-BR02-667788', '2034-09-30', 'IC-66558844', '2027-09-30', 'PMT-GAY-2210', '2027-09-30', '2027-09-30', '2027-09-30', 'active'),
('d0000001-0000-4000-8000-000000000005', 'c0000001-0000-4000-8000-000000000005', 'a0000001-0000-4000-8000-000000000004', 'BR06CA3321', 'Honda',  'Amaze',       'Silver',       2021, 'RC-BR06-445566', '2036-11-30', 'IC-33119977', '2027-11-30', 'PMT-MZF-1180', '2027-11-30', '2027-11-30', '2027-11-30', 'active'),
-- Applicants' vehicles. Dates relative to CURRENT_DATE, for the same reason
-- the drivers' are. Imran (c…0008) has not registered one yet, which is what
-- the queue should show as an incomplete application.
('d0000001-0000-4000-8000-000000000006', 'c0000001-0000-4000-8000-000000000006', 'a0000001-0000-4000-8000-000000000002', 'BR01PA9087', 'Bajaj',  'RE Compact',  'Yellow-Green', 2022, 'RC-BR01-990011', CURRENT_DATE + 2500, 'IC-77880033', CURRENT_DATE + 300, 'PMT-PAT-6620', CURRENT_DATE + 400, CURRENT_DATE + 500, CURRENT_DATE + 200, 'pending'),
-- Insurance lapsed, PUC nearly due: the pair the console must flag.
('d0000001-0000-4000-8000-000000000007', 'c0000001-0000-4000-8000-000000000007', 'a0000001-0000-4000-8000-000000000001', 'BR02BK5512', 'TVS',    'Jupiter',     'Grey',         2021, 'RC-BR02-220044', CURRENT_DATE + 1800, 'IC-55220088', CURRENT_DATE - 18,  NULL,           NULL,               CURRENT_DATE + 600, CURRENT_DATE + 21,  'pending'),
-- Their autos.
('d0000001-0000-4000-8000-000000000010', 'c0000001-0000-4000-8000-000000000010', 'a0000001-0000-4000-8000-000000000002', 'BR01PA3356', 'Bajaj',  'RE Compact',  'Yellow-Green', 2020, 'RC-BR01-445566', '2035-06-30', 'IC-33442211', '2027-06-30', 'PMT-PAT-5538', '2027-06-30', '2027-06-30', '2027-06-30', 'active'),
('d0000001-0000-4000-8000-000000000011', 'c0000001-0000-4000-8000-000000000011', 'a0000001-0000-4000-8000-000000000002', 'BR01PA7741', 'Piaggio','Ape City',    'Yellow-Green', 2021, 'RC-BR01-889900', '2036-01-31', 'IC-99002233', '2027-01-31', 'PMT-PAT-7714', '2027-01-31', '2027-01-31', '2027-01-31', 'active');

-- An applicant's vehicle is not yet their active one: the trigger that keeps
-- availability honest treats active_vehicle_id as "this is what they drive",
-- and nobody drives until they are verified.
UPDATE drivers d SET active_vehicle_id = v.id
  FROM vehicles v
 WHERE v.driver_id = d.id AND d.verification_status = 'verified';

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

-- -----------------------------------------------------------------------------
-- Surge windows
-- -----------------------------------------------------------------------------
INSERT INTO surge_pricing (id, city, vehicle_type_id, zone_name, multiplier, day_of_week, start_time, end_time, reason, created_by_admin_id) VALUES
('a1000001-0000-4000-8000-000000000001', 'Patna', NULL, 'City-wide morning peak', 1.30, NULL, '08:30', '10:30', 'Office rush', '20000001-0000-4000-8000-000000000002'),
('a1000001-0000-4000-8000-000000000002', 'Patna', NULL, 'City-wide evening peak', 1.40, NULL, '17:30', '20:00', 'Office rush', '20000001-0000-4000-8000-000000000002'),
('a1000001-0000-4000-8000-000000000003', 'Patna', 'a0000001-0000-4000-8000-000000000003', 'Patna Junction night', 1.50, NULL, '22:00', '02:00', 'Late train arrivals', '20000001-0000-4000-8000-000000000002');

-- -----------------------------------------------------------------------------
-- Promo codes
-- -----------------------------------------------------------------------------
INSERT INTO promo_codes (id, code, title, description, discount_type, discount_value, max_discount_amount, min_fare_amount,
                         applicable_cities, first_ride_only, usage_limit_total, usage_limit_per_user, valid_from, valid_to, created_by_admin_id) VALUES
('10000001-0000-4000-8000-000000000001', 'SAWAARI50', 'Flat ₹50 off',    '₹50 off your first ride with Sawaari.',        'flat',       50.00,  NULL,  80.00, NULL,               true,  10000, 1, now() - interval '30 days', now() + interval '180 days', '20000001-0000-4000-8000-000000000002'),
('10000001-0000-4000-8000-000000000002', 'PATNA20',   '20% off in Patna','20% off, up to ₹40, on rides inside Patna.',   'percentage', 20.00,  40.00, 60.00, ARRAY['Patna'],     false, 50000, 5, now() - interval '10 days', now() + interval '60 days',  '20000001-0000-4000-8000-000000000002'),
('10000001-0000-4000-8000-000000000003', 'AUTO10',    '₹10 off autos',   '₹10 off every auto ride, all cities.',         'flat',       10.00,  NULL,   0.00, NULL,               false, NULL,  20, now() - interval '5 days',  now() + interval '25 days',  '20000001-0000-4000-8000-000000000002');

-- -----------------------------------------------------------------------------
-- Wallets — one per rider (owner_type 'rider', owner_id = users.id) and one per
-- driver (owner_type 'driver', owner_id = drivers.id).
-- -----------------------------------------------------------------------------
INSERT INTO wallets (id, owner_type, owner_id)
SELECT ('11000001-0000-4000-8000-0000000000' || lpad((row_number() OVER (ORDER BY u.created_at))::text, 2, '0'))::uuid, 'rider', u.id
  FROM users u
 WHERE NOT EXISTS (SELECT 1 FROM drivers d WHERE d.user_id = u.id);

INSERT INTO wallets (id, owner_type, owner_id)
SELECT ('12000001-0000-4000-8000-0000000000' || lpad((row_number() OVER (ORDER BY d.created_at))::text, 2, '0'))::uuid, 'driver', d.id
  FROM drivers d;

COMMIT;

-- =============================================================================
-- The canonical demo ride — the one the mockup and every JSON fixture show.
-- Note what is NOT in the column list: base_fare, distance_fare, time_fare,
-- total_fare, commission_amount, driver_earning. The database prices the trip.
-- =============================================================================
BEGIN;

SET LOCAL app.actor_type = 'system';

DO $seed$
DECLARE
    ist_today timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata')) AT TIME ZONE 'Asia/Kolkata';
    t0        timestamptz;
BEGIN
    t0 := ist_today + interval '9 hours 12 minutes';

    INSERT INTO trips (
        id, trip_code, rider_id, driver_id, vehicle_id, vehicle_type_id, city,
        pickup_address, pickup_location, drop_address, drop_location,
        actual_drop_address, actual_drop_location,
        status, otp, otp_verified_at,
        requested_at, accepted_at, arrived_at, started_at, completed_at,
        estimated_distance_km, estimated_duration_minutes,
        distance_km, duration_minutes, waiting_minutes, surge_multiplier,
        payment_method, payment_status
    ) VALUES (
        '90000001-0000-4000-8000-000000000001', 'SWR-PAT001',
        'b0000001-0000-4000-8000-000000000001',   -- Rahul Kumar
        'c0000001-0000-4000-8000-000000000001',   -- Suresh Yadav
        'd0000001-0000-4000-8000-000000000001',   -- BR01PA1234
        'a0000001-0000-4000-8000-000000000002',   -- Auto
        'Patna',
        'Gandhi Maidan, Patna',  ST_SetSRID(ST_MakePoint(85.1445, 25.6127), 4326)::geography,
        'Patna Junction, Patna', ST_SetSRID(ST_MakePoint(85.1372, 25.6015), 4326)::geography,
        'Patna Junction, Patna', ST_SetSRID(ST_MakePoint(85.1372, 25.6015), 4326)::geography,
        'completed', '3457', t0 + interval '5 minutes',
        t0,
        t0 + interval '40 seconds',
        t0 + interval '4 minutes',
        t0 + interval '5 minutes',
        t0 + interval '17 minutes',
        3.00, 12,
        3.00, 12, 0, 1.00,
        'cash', 'success'
    );

    INSERT INTO payments (id, trip_id, rider_id, method, status, amount, collected_by_driver, paid_at)
    SELECT '13000001-0000-4000-8000-000000000001', t.id, t.rider_id, 'cash', 'success', t.total_fare, true, t.completed_at
      FROM trips t WHERE t.id = '90000001-0000-4000-8000-000000000001';

    -- Rider rates driver 5★ with a ₹10 tip; driver rates rider 5★.
    INSERT INTO ratings (id, trip_id, role, rater_user_id, ratee_user_id, driver_id, score, tags, comment, tip_amount) VALUES
    ('14000001-0000-4000-8000-000000000001', '90000001-0000-4000-8000-000000000001', 'rider_to_driver',
        'b0000001-0000-4000-8000-000000000001', 'b0000001-0000-4000-8000-000000000010', 'c0000001-0000-4000-8000-000000000001',
        5, ARRAY['Safe driving', 'Clean vehicle', 'On time'], 'Bahut accha ride tha. Time par pahunch gaye.', 10.00),
    ('14000001-0000-4000-8000-000000000002', '90000001-0000-4000-8000-000000000001', 'driver_to_rider',
        'b0000001-0000-4000-8000-000000000010', 'b0000001-0000-4000-8000-000000000001', NULL,
        5, ARRAY['Polite', 'Ready on time'], NULL, 0.00);
END
$seed$;

-- -----------------------------------------------------------------------------
-- A fuller day for Suresh Yadav so the driver Earnings screen has real numbers.
-- -----------------------------------------------------------------------------
DO $seed$
DECLARE
    ist_today timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata')) AT TIME ZONE 'Asia/Kolkata';
    r         record;
    t0        timestamptz;
    new_id    uuid;
BEGIN
    FOR r IN SELECT * FROM (VALUES
        ( 1, '07:20', 'Kankarbagh Colony More, Patna', 85.1600, 25.5867, 'Patna Junction, Patna',       85.1372, 25.6015, 4.60, 18, 'cash'),
        ( 2, '08:05', 'Patna Junction, Patna',         85.1372, 25.6015, 'Boring Road Chauraha, Patna', 85.1120, 25.6197, 3.80, 15, 'upi'),
        ( 3, '08:50', 'Boring Road Chauraha, Patna',   85.1120, 25.6197, 'Patna Zoo, Bailey Road',      85.0980, 25.6115, 2.40, 11, 'cash'),
        ( 4, '10:05', 'Rajendra Nagar Terminal, Patna',85.1580, 25.6060, 'Gandhi Maidan, Patna',        85.1445, 25.6127, 2.90, 13, 'cash'),
        ( 5, '10:55', 'Ashiana Nagar, Patna',          85.1145, 25.6303, 'Patna Womens College',        85.1400, 25.6180, 3.30, 14, 'upi'),
        ( 6, '11:40', 'Patna Sahib Gurudwara',         85.2260, 25.5960, 'Kankarbagh Colony More, Patna',85.1600, 25.5867, 6.90, 24, 'cash'),
        ( 7, '13:10', 'Gandhi Maidan, Patna',          85.1445, 25.6127, 'Danapur Cantonment, Patna',   85.0470, 25.6350,10.40, 32, 'cash'),
        ( 8, '14:25', 'Danapur Cantonment, Patna',     85.0470, 25.6350, 'Saguna More, Patna',          85.0580, 25.6280, 1.60,  8, 'cash'),
        ( 9, '15:30', 'Saguna More, Patna',            85.0580, 25.6280, 'Bailey Road Sachivalaya',     85.1000, 25.6135, 5.20, 20, 'upi'),
        (10, '16:40', 'Bailey Road Sachivalaya',       85.1000, 25.6135, 'Patna Museum',                85.1330, 25.6155, 3.10, 14, 'cash'),
        (11, '17:35', 'Patna Museum',                  85.1330, 25.6155, 'Rajendra Nagar Terminal, Patna',85.1580,25.6060, 3.60, 16, 'wallet')
    ) AS x(n, hhmm, p_addr, p_lon, p_lat, d_addr, d_lon, d_lat, dist, mins, pm)
    LOOP
        t0 := ist_today + (r.hhmm || ':00')::interval;
        new_id := gen_random_uuid();

        INSERT INTO trips (
            id, rider_id, driver_id, vehicle_id, vehicle_type_id, city,
            pickup_address, pickup_location, drop_address, drop_location,
            actual_drop_address, actual_drop_location,
            status, otp_verified_at,
            requested_at, accepted_at, arrived_at, started_at, completed_at,
            estimated_distance_km, estimated_duration_minutes,
            distance_km, duration_minutes, waiting_minutes, surge_multiplier,
            payment_method, payment_status
        ) VALUES (
            new_id,
            (ARRAY['b0000001-0000-4000-8000-000000000001',
                   'b0000001-0000-4000-8000-000000000002',
                   'b0000001-0000-4000-8000-000000000003'])[1 + (r.n % 3)]::uuid,
            'c0000001-0000-4000-8000-000000000001',
            'd0000001-0000-4000-8000-000000000001',
            'a0000001-0000-4000-8000-000000000002',
            'Patna',
            r.p_addr, ST_SetSRID(ST_MakePoint(r.p_lon, r.p_lat), 4326)::geography,
            r.d_addr, ST_SetSRID(ST_MakePoint(r.d_lon, r.d_lat), 4326)::geography,
            r.d_addr, ST_SetSRID(ST_MakePoint(r.d_lon, r.d_lat), 4326)::geography,
            'completed', t0 + interval '4 minutes',
            t0, t0 + interval '35 seconds', t0 + interval '3 minutes', t0 + interval '4 minutes',
            t0 + interval '4 minutes' + (r.mins || ' minutes')::interval,
            r.dist, r.mins, r.dist, r.mins, 0, 1.00,
            r.pm::payment_method, 'success'
        );

        INSERT INTO payments (trip_id, rider_id, method, status, amount, collected_by_driver, paid_at)
        SELECT t.id, t.rider_id, t.payment_method, 'success', t.total_fare, (t.payment_method = 'cash'), t.completed_at
          FROM trips t WHERE t.id = new_id;
    END LOOP;
END
$seed$;

-- -----------------------------------------------------------------------------
-- One live ride in progress (a different rider and driver, so the one-live-trip
-- constraints stay satisfied) and one ride request still searching.
-- -----------------------------------------------------------------------------
INSERT INTO trips (
    id, trip_code, rider_id, driver_id, vehicle_id, vehicle_type_id, city,
    pickup_address, pickup_location, drop_address, drop_location,
    status, otp, otp_verified_at,
    requested_at, accepted_at, arrived_at, started_at,
    estimated_distance_km, estimated_duration_minutes,
    distance_km, duration_minutes, surge_multiplier, payment_method
) VALUES (
    '90000001-0000-4000-8000-000000000002', 'SWR-PAT002',
    'b0000001-0000-4000-8000-000000000003',   -- Anjali Verma
    'c0000001-0000-4000-8000-000000000002',   -- Mohammad Irfan
    'd0000001-0000-4000-8000-000000000002',   -- BR01CX8890, Cab Mini
    'a0000001-0000-4000-8000-000000000003',
    'Patna',
    'Boring Road Chauraha, Patna',        ST_SetSRID(ST_MakePoint(85.1120, 25.6197), 4326)::geography,
    'Jay Prakash Narayan Airport, Patna', ST_SetSRID(ST_MakePoint(85.0880, 25.5913), 4326)::geography,
    'in_progress', '8210', now() - interval '6 minutes',
    now() - interval '11 minutes', now() - interval '10 minutes', now() - interval '7 minutes', now() - interval '6 minutes',
    5.40, 19, 2.10, 6, 1.30, 'upi'
);

INSERT INTO trip_locations (trip_id, driver_id, location, bearing, speed_kmph, accuracy_m, recorded_at)
SELECT '90000001-0000-4000-8000-000000000002', 'c0000001-0000-4000-8000-000000000002',
       ST_SetSRID(ST_MakePoint(85.1120 - (g * 0.0025), 25.6197 - (g * 0.0028)), 4326)::geography,
       218.00, 24.00 + (g % 5) * 3, 8.00, now() - ((6 - g * 0.5) || ' minutes')::interval
  FROM generate_series(0, 10) AS g;

-- -----------------------------------------------------------------------------
-- Three more trips in flight, so the operations console has a board worth
-- looking at: one still unassigned (what dispatch and ops actually act on),
-- one accepted in Gaya, one with the driver waiting at the pickup point in
-- Muzaffarpur. Each uses a rider and a driver nobody else holds, so the
-- one-live-trip-per-rider and per-driver indexes stay satisfied.
--
-- These deliberately avoid Rahul, Priya, Anjali, Suresh and Irfan, who are the
-- rows backend/test/postgres-repositories.spec.ts creates and cancels trips
-- for. A test run must not empty the demo board.
-- -----------------------------------------------------------------------------
INSERT INTO trips (
    id, trip_code, rider_id, driver_id, vehicle_id, vehicle_type_id, city,
    pickup_address, pickup_location, drop_address, drop_location,
    status, otp, requested_at, accepted_at, arrived_at,
    estimated_distance_km, estimated_duration_minutes,
    distance_km, duration_minutes, surge_multiplier, payment_method
) VALUES
-- Waiting for a driver. No driver_id, which is what the board flags as unassigned.
(
    '90000001-0000-4000-8000-000000000003', 'SWR-PAT003',
    'b0000001-0000-4000-8000-000000000006',   -- Manish Kumar
    NULL, NULL,
    'a0000001-0000-4000-8000-000000000002',   -- Auto
    'Patna',
    'Kurji More, Patna',        ST_SetSRID(ST_MakePoint(85.1015, 25.6265), 4326)::geography,
    'Patna Women''s College',   ST_SetSRID(ST_MakePoint(85.1256, 25.6188), 4326)::geography,
    'requested', '5192', now() - interval '70 seconds', NULL, NULL,
    2.60, 11, 0, 0, 1.00, 'cash'
),
-- Accepted; the driver is on the way to the pickup point.
(
    '90000001-0000-4000-8000-000000000004', 'SWR-GAY001',
    'b0000001-0000-4000-8000-000000000004',   -- Vikash Ranjan
    'c0000001-0000-4000-8000-000000000004',   -- Manoj Sahni
    'd0000001-0000-4000-8000-000000000004',   -- BR02PA7712, Auto
    'a0000001-0000-4000-8000-000000000002',
    'Gaya',
    'Ramna Road, Gaya',         ST_SetSRID(ST_MakePoint(85.0002, 24.7955), 4326)::geography,
    'Gaya Junction',            ST_SetSRID(ST_MakePoint(84.9930, 24.8020), 4326)::geography,
    'accepted', '7043', now() - interval '4 minutes', now() - interval '3 minutes', NULL,
    1.90, 9, 0, 0, 1.00, 'upi'
),
-- Driver has arrived; the rider has not read out the OTP yet.
(
    '90000001-0000-4000-8000-000000000005', 'SWR-MUZ001',
    'b0000001-0000-4000-8000-000000000005',   -- Sunita Devi
    'c0000001-0000-4000-8000-000000000005',   -- Birendra Thakur
    'd0000001-0000-4000-8000-000000000005',   -- BR06CA3321, Cab Sedan
    'a0000001-0000-4000-8000-000000000004',
    'Muzaffarpur',
    'Kalambagh Road, Muzaffarpur', ST_SetSRID(ST_MakePoint(85.3910, 26.1197), 4326)::geography,
    'Muzaffarpur Junction',        ST_SetSRID(ST_MakePoint(85.3780, 26.1180), 4326)::geography,
    'arrived', '6628', now() - interval '9 minutes', now() - interval '8 minutes', now() - interval '40 seconds',
    3.10, 13, 0, 0, 1.20, 'cash'
);

INSERT INTO ride_requests (
    id, rider_id, vehicle_type_id, city,
    pickup_address, pickup_location, drop_address, drop_location,
    estimated_distance_km, estimated_duration_minutes, estimated_fare,
    surge_multiplier, payment_method, status, search_radius_metres, drivers_notified, dispatch_attempts, expires_at
) VALUES (
    '15000001-0000-4000-8000-000000000001',
    'b0000001-0000-4000-8000-000000000002',   -- Priya Singh
    'a0000001-0000-4000-8000-000000000002',   -- Auto
    'Patna',
    'Rajendra Nagar Terminal, Patna', ST_SetSRID(ST_MakePoint(85.1580, 25.6060), 4326)::geography,
    'Patna Museum, Patna',            ST_SetSRID(ST_MakePoint(85.1330, 25.6155), 4326)::geography,
    3.40, 15, 78.00, 1.00, 'upi', 'searching', 3000, 4, 1, now() + interval '3 minutes'
);

-- -----------------------------------------------------------------------------
-- Wallet activity
-- -----------------------------------------------------------------------------
-- Anjali tops up ₹500 and it is her default payment method.
INSERT INTO wallet_transactions (wallet_id, type, category, amount, balance_before, balance_after, reference, description)
SELECT w.id, 'credit', 'topup', 500.00, 0, 0, 'TOPUP-DEMO-0001', 'Wallet top-up via UPI'
  FROM wallets w WHERE w.owner_type = 'rider' AND w.owner_id = 'b0000001-0000-4000-8000-000000000003';

-- Suresh keeps a float in his driver wallet; the commission on the cash demo
-- ride is debited from it because he collected the full ₹90 in cash.
INSERT INTO wallet_transactions (wallet_id, type, category, amount, balance_before, balance_after, reference, description)
SELECT w.id, 'credit', 'topup', 1000.00, 0, 0, 'TOPUP-DEMO-0002', 'Driver float top-up'
  FROM wallets w WHERE w.owner_type = 'driver' AND w.owner_id = 'c0000001-0000-4000-8000-000000000001';

INSERT INTO wallet_transactions (wallet_id, type, category, amount, balance_before, balance_after, trip_id, reference, description)
SELECT w.id, 'debit', 'commission', t.commission_amount, 0, 0, t.id, 'COMM-' || t.trip_code,
       'Platform commission on ' || t.trip_code
  FROM wallets w
  CROSS JOIN trips t
 WHERE w.owner_type = 'driver'
   AND w.owner_id = 'c0000001-0000-4000-8000-000000000001'
   AND t.id = '90000001-0000-4000-8000-000000000001';

-- -----------------------------------------------------------------------------
-- Support and safety
-- -----------------------------------------------------------------------------
INSERT INTO sos_alerts (id, trip_id, raised_by_type, raised_by_id, location, status, note, acknowledged_by_admin_id, acknowledged_at, resolved_at, resolution_note, created_at)
VALUES ('16000001-0000-4000-8000-000000000001', NULL, 'rider', 'b0000001-0000-4000-8000-000000000002',
        ST_SetSRID(ST_MakePoint(85.1400, 25.6100), 4326)::geography, 'false_alarm',
        'SOS button pressed accidentally in pocket.', '20000001-0000-4000-8000-000000000003',
        now() - interval '20 days' + interval '2 minutes', now() - interval '20 days' + interval '9 minutes',
        'Rider confirmed on call that it was accidental.', now() - interval '20 days');

INSERT INTO support_tickets (raised_by_type, raised_by_id, trip_id, category, subject, description, status, priority, assigned_to_admin_id) VALUES
('rider',  'b0000001-0000-4000-8000-000000000001', '90000001-0000-4000-8000-000000000001', 'lost_item',
    'Left my umbrella in the auto', 'I think I left a black umbrella in BR01PA1234 this morning. Can you check with the driver?', 'in_progress', 'medium', '20000001-0000-4000-8000-000000000003'),
('driver', 'c0000001-0000-4000-8000-000000000003', NULL, 'payout',
    'Weekly payout not received', 'Last week payout has not reached my bank account yet. Please check.', 'open', 'high', NULL);

INSERT INTO notifications (recipient_type, recipient_id, channel, title, body, data, trip_id, status, sent_at) VALUES
('rider', 'b0000001-0000-4000-8000-000000000001', 'push', 'Suresh is on the way',
    'Your Auto BR01PA1234 will reach Gandhi Maidan in about 4 minutes.',
    '{"screen":"trip","action":"driver_assigned"}'::jsonb, '90000001-0000-4000-8000-000000000001', 'delivered', now() - interval '2 hours'),
('rider', 'b0000001-0000-4000-8000-000000000001', 'push', 'Trip complete',
    'You paid ₹90 in cash. Rate your ride with Suresh Yadav.',
    '{"screen":"rating"}'::jsonb, '90000001-0000-4000-8000-000000000001', 'delivered', now() - interval '105 minutes'),
('driver', 'c0000001-0000-4000-8000-000000000001', 'push', 'New ride request',
    'Pickup at Rajendra Nagar Terminal — 1.2 km away.',
    '{"screen":"ride_request"}'::jsonb, NULL, 'sent', now() - interval '3 minutes');

COMMIT;

-- =============================================================================
-- Assertions. These are the contract between this seed, schema.sql and every
-- mock fixture in the app. If any of them fail, the seed load fails loudly
-- rather than leaving the app agreeing with numbers the database rejects.
-- =============================================================================
DO $verify$
DECLARE
    t trips%ROWTYPE;
    v_driver_rating numeric;
    v_wallet_balance numeric;
BEGIN
    SELECT * INTO t FROM trips WHERE trip_code = 'SWR-PAT001';

    IF t.base_fare <> 40.00 OR t.distance_fare <> 32.00 OR t.time_fare <> 18.00 THEN
        RAISE EXCEPTION 'SEED CHECK FAILED: expected fare components 40/32/18, got %/%/%', t.base_fare, t.distance_fare, t.time_fare;
    END IF;
    IF t.total_fare <> 90.00 THEN
        RAISE EXCEPTION 'SEED CHECK FAILED: expected total fare 90.00, got %', t.total_fare;
    END IF;
    IF t.commission_percent <> 15.00 OR t.commission_amount <> 13.50 THEN
        RAISE EXCEPTION 'SEED CHECK FAILED: expected 15%% / ₹13.50 commission, got %%% / %', t.commission_percent, t.commission_amount;
    END IF;
    IF t.driver_earning <> 76.50 THEN
        RAISE EXCEPTION 'SEED CHECK FAILED: expected driver earning 76.50, got %', t.driver_earning;
    END IF;
    IF t.otp <> '3457' THEN
        RAISE EXCEPTION 'SEED CHECK FAILED: expected OTP 3457, got %', t.otp;
    END IF;

    SELECT rating_average INTO v_driver_rating FROM drivers WHERE id = 'c0000001-0000-4000-8000-000000000001';
    IF v_driver_rating <> 5.00 THEN
        RAISE EXCEPTION 'SEED CHECK FAILED: expected Suresh Yadav rating 5.00, got %', v_driver_rating;
    END IF;

    SELECT balance INTO v_wallet_balance FROM wallets w
     WHERE w.owner_type = 'driver' AND w.owner_id = 'c0000001-0000-4000-8000-000000000001';
    IF v_wallet_balance <> 986.50 THEN
        RAISE EXCEPTION 'SEED CHECK FAILED: expected driver wallet 986.50 (1000 - 13.50), got %', v_wallet_balance;
    END IF;

    RAISE NOTICE 'Seed verified: SWR-PAT001 = ₹% total, ₹% commission, ₹% to the driver, OTP %.',
        t.total_fare, t.commission_amount, t.driver_earning, t.otp;
END
$verify$;
