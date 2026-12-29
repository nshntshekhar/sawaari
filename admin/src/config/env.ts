/**
 * The complete contract between the console and its environment.
 *
 * Mirrors backend/src/config/env.validation.ts in intent: read everything
 * once, check it here, and fail loudly at startup rather than surfacing as an
 * undefined three screens later. Vite inlines these at build time, so a
 * production bundle carries whatever was set when it was built.
 */

const asBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
};

const asInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const raw = import.meta.env;

const useMockData = asBoolean(raw.VITE_USE_MOCK_DATA as string | undefined, true);
const apiBaseUrl = ((raw.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/+$/, '');

if (!useMockData && !apiBaseUrl) {
  throw new Error(
    'VITE_API_BASE_URL is required when VITE_USE_MOCK_DATA is false. See admin/.env.example.',
  );
}

export const env = {
  useMockData,
  apiBaseUrl,
  mapTileUrl:
    (raw.VITE_MAP_TILE_URL as string | undefined) ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  mapAttribution:
    (raw.VITE_MAP_ATTRIBUTION as string | undefined) ?? '© OpenStreetMap contributors',
  liveRefreshMs: asInt(raw.VITE_LIVE_REFRESH_MS as string | undefined, 10_000),
  isDevelopment: raw.DEV === true,
} as const;

export type Env = typeof env;
