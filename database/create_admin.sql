-- =============================================================================
-- Sawaari — create the first back-office operator
--
--   psql -d sawaari -v ON_ERROR_STOP=1 \
--        -v name="Amit Ranjan" \
--        -v email=amit@yourdomain.in \
--        -v phone=+919431000001 \
--        -v role=super_admin \
--        -f database/create_admin.sql
--
-- Or:  npm run db:admin -- -v name="..." -v email=... -v phone=... -v role=...
--
-- reference_data.sql deliberately creates no admin accounts, because a real
-- deployment must not inherit a shared demo password. This is how the first
-- operator is made instead: one account, one password, typed by the person who
-- will use it.
--
-- The password is asked for at a prompt rather than passed on the command
-- line, so it stays out of your shell history and out of the process list that
-- anyone else on the machine can read. Be aware of two things it does NOT do:
-- psql has no hidden-input prompt, so the password is visible on screen as you
-- type it, and it travels to the server inside an ordinary statement, so a
-- server with log_statement = 'all' will record it. On a managed database,
-- check that setting first.
--
-- It is hashed by pgcrypto's crypt() with a bcrypt salt inside the database —
-- the same call the console's sign-in compares against — so the plaintext is
-- never stored.
--
-- Roles: super_admin, ops_manager, support_agent, finance, read_only.
-- city_scope is left NULL (all cities). Narrow it afterwards from the console,
-- or with: UPDATE admin_users SET city_scope = ARRAY['Patna'] WHERE email = '…';
--
-- Run it again with a different email to add more operators. Running it twice
-- with the same email fails rather than silently resetting that person's
-- password.
-- =============================================================================

\set ON_ERROR_STOP on

\prompt 'Password for the new operator: ' sawaari_pw
\prompt 'Repeat the password: ' sawaari_pw_again

BEGIN;

SET LOCAL app.actor_type = 'admin';

/*
 * The values go through a temporary table rather than straight into the block
 * below: psql does not substitute :'variables' inside a dollar-quoted body, so
 * a DO block cannot read them directly. The table lives and dies with this
 * session and is dropped before the transaction commits.
 */
CREATE TEMP TABLE sawaari_new_admin ON COMMIT DROP AS
SELECT trim(:'name')          AS full_name,
       lower(trim(:'email'))  AS email,
       trim(:'phone')         AS phone,
       trim(:'role')          AS role,
       :'sawaari_pw'          AS pw,
       :'sawaari_pw_again'    AS pw_again;

DO $create$
DECLARE
    v_name    text;
    v_email   text;
    v_phone   text;
    v_role    text;
    v_pw      text;
    v_pw2     text;
    v_id      uuid;
BEGIN
    SELECT full_name, email, phone, role, pw, pw_again
      INTO v_name, v_email, v_phone, v_role, v_pw, v_pw2
      FROM sawaari_new_admin;
    IF v_name = '' OR v_email = '' OR v_phone = '' OR v_role = '' THEN
        RAISE EXCEPTION 'name, email, phone and role are all required. See the header of this file.';
    END IF;

    IF v_pw <> v_pw2 THEN
        RAISE EXCEPTION 'The two passwords do not match. Nothing was created.';
    END IF;

    IF v_role NOT IN ('super_admin', 'ops_manager', 'support_agent', 'finance', 'read_only') THEN
        RAISE EXCEPTION 'Unknown role "%". Valid roles: super_admin, ops_manager, support_agent, finance, read_only.', v_role;
    END IF;

    -- Checked before the length rule, so somebody pasting the demo password is
    -- told what is actually wrong with it rather than being sent off to count
    -- characters. (It is eleven, so it would fail the next check anyway.)
    IF v_pw = 'Sawaari@123' THEN
        RAISE EXCEPTION 'That is the demo password from demo_data.sql. Choose one of your own.';
    END IF;

    /*
     * Twelve characters, not eight. This account can read every rider's phone
     * number and live location and can put a driver on the road, so it is worth
     * more to an attacker than an ordinary login. The console has a five-
     * attempts-a-minute limit on sign-in, which makes online guessing slow, but
     * says nothing about a leaked hash.
     */
    IF length(v_pw) < 12 THEN
        RAISE EXCEPTION 'Password must be at least 12 characters. Nothing was created.';
    END IF;

    IF EXISTS (SELECT 1 FROM admin_users WHERE lower(email) = v_email) THEN
        RAISE EXCEPTION 'An operator with the email % already exists. To change their password, do it from the console.', v_email;
    END IF;

    INSERT INTO admin_users (full_name, email, phone, password_hash, role, city_scope)
    VALUES (v_name, v_email, v_phone, crypt(v_pw, gen_salt('bf')), v_role::admin_role, NULL)
    RETURNING id INTO v_id;

    RAISE NOTICE 'Created % <%> as % (id %). They can sign in to the console now.',
        v_name, v_email, v_role, v_id;
END
$create$;

COMMIT;
