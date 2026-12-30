-- -----------------------------------------------------------------------------
-- Refresh the demo drivers' GPS fixes
--
-- fn_nearby_drivers ignores a driver whose last fix is more than two minutes
-- old, which is right: a phone that stopped reporting is not a car you can send
-- to a rider. But a seeded database is a snapshot. Two minutes after db:seed
-- every driver in it is stale, the map empties, and dispatch correctly finds
-- nobody — which looks like a broken app rather than a correct one.
--
-- This script moves each online driver's fix forward to now, keeping the
-- relative recency the seed set up, so a demo can be run at any time without
-- reloading the whole database. It touches nothing else.
--
--   npm run db:refresh
--
-- Drivers who are offline or on a trip keep their stale fixes: those are
-- meant to look stale.
-- -----------------------------------------------------------------------------

-- Each online driver is given a fix a few seconds old, keeping the order the
-- seed put them in (freshest stays freshest) but compressing the spread so
-- every one of them lands inside the two-minute window. Spreading them by
-- their original gaps does not work: the seed's own spread is wider than the
-- window, so most of the city would still be invisible on a database seeded
-- one minute ago.
WITH ordered AS (
    SELECT id,
           row_number() OVER (ORDER BY location_updated_at DESC) AS position
      FROM drivers
     WHERE availability = 'online'
       AND location_updated_at IS NOT NULL
)
UPDATE drivers d
   SET location_updated_at = now() - (ordered.position * interval '8 seconds')
  FROM ordered
 WHERE ordered.id = d.id;

DO $$
DECLARE
    v_fresh integer;
BEGIN
    SELECT count(*) INTO v_fresh
      FROM drivers
     WHERE availability = 'online'
       AND location_updated_at > now() - interval '2 minutes';

    RAISE NOTICE 'Refreshed driver locations: % online drivers now have a fresh fix.', v_fresh;
END;
$$;
