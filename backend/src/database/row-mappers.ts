import { GeoPoint, IsoDate, IsoDateTime, Money } from '@sawaari/shared';
import { parseMoney } from '@sawaari/shared';

/**
 * Row -> domain conversions used by every Postgres repository.
 *
 * Postgres hands back `numeric` as a string and `geography` as WKB hex; both
 * are normalised here, once, so nothing above the repository layer deals with
 * driver representations. Geography columns are always selected through
 * `ST_X`/`ST_Y` (see the queries) rather than parsed from hex.
 */

export const toMoney = (value: unknown): Money => parseMoney(value as string | number | null);

export const toNumber = (value: unknown, fallback = 0): number => {
  if (value === null || value === undefined) return fallback;
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const toInt = (value: unknown, fallback = 0): number => {
  if (value === null || value === undefined) return fallback;
  const parsed = typeof value === 'number' ? Math.trunc(value) : Number.parseInt(String(value), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const toIso = (value: unknown): IsoDateTime | null =>
  value instanceof Date ? value.toISOString() : value === null || value === undefined ? null : String(value);

export const toIsoRequired = (value: unknown): IsoDateTime => toIso(value) ?? new Date(0).toISOString();

export const toIsoDate = (value: unknown): IsoDate | null => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
};

export const toText = (value: unknown): string | null =>
  value === null || value === undefined ? null : String(value);

export const toBool = (value: unknown): boolean => value === true || value === 't' || value === 'true';

export const toStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((item) => String(item)) : [];

export const toNullableStringArray = (value: unknown): string[] | null =>
  Array.isArray(value) ? value.map((item) => String(item)) : null;

/**
 * Builds a GeoPoint from the `<prefix>_lon` / `<prefix>_lat` columns the
 * queries project with ST_X/ST_Y.
 */
export const toGeoPoint = (
  row: Record<string, unknown>,
  prefix: string,
): GeoPoint | null => {
  const lon = row[`${prefix}_lon`];
  const lat = row[`${prefix}_lat`];
  if (lon === null || lon === undefined || lat === null || lat === undefined) return null;
  return { longitude: toNumber(lon), latitude: toNumber(lat) };
};

export const requireGeoPoint = (row: Record<string, unknown>, prefix: string): GeoPoint =>
  toGeoPoint(row, prefix) ?? { longitude: 0, latitude: 0 };

/** A parameter for a geography(Point,4326) column. */
export const geoParams = (point: GeoPoint): [number, number] => [point.longitude, point.latitude];

/** SQL fragment projecting a geography column as `<alias>_lon` / `<alias>_lat`. */
export const selectPoint = (column: string, alias: string): string =>
  `ST_X(${column}::geometry) AS ${alias}_lon, ST_Y(${column}::geometry) AS ${alias}_lat`;

/** SQL fragment turning two placeholders into a geography point. */
export const pointParam = (lonIndex: number, latIndex: number): string =>
  `ST_SetSRID(ST_MakePoint($${lonIndex}, $${latIndex}), 4326)::geography`;
