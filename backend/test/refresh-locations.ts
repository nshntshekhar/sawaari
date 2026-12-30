import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Bring the seeded drivers' GPS fixes back inside the live window.
 *
 * fn_nearby_drivers ignores a fix older than two minutes, so any suite that
 * asks "who is nearby?" silently depends on how recently the database was
 * seeded — green right after db:reset, red twenty minutes later, with nothing
 * in the diff to explain it. Running the same script the demo uses removes
 * that dependency.
 */
export async function refreshDriverLocations(run: (sql: string) => Promise<unknown>): Promise<void> {
  const sql = readFileSync(join(__dirname, '../../database/refresh_locations.sql'), 'utf8');
  await run(sql);
}
