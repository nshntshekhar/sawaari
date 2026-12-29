/**
 * The environment every spec boots with. Set before AppModule is imported so
 * ConfigModule's validation sees it.
 */
export function useTestEnv(overrides: Record<string, string> = {}): void {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    PORT: '3999',
    API_PREFIX: 'api/v1',
    USE_MOCK_DATA: 'true',
    JWT_SECRET: 'test-secret-that-is-definitely-long-enough-32',
    JWT_REFRESH_SECRET: 'test-refresh-secret-that-is-long-enough-32ch',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '30d',
    CORS_ORIGINS: 'http://localhost:8081',
    LOG_LEVEL: 'silent',
    LOG_PRETTY: 'false',
    SWAGGER_ENABLED: 'true',
    ...overrides,
  });
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Reference instants, anchored to today rather than written down.
 *
 * src/fixtures/index.ts rebases every fixture timestamp onto the current IST
 * day, so a promo seeded as `now() - interval '10 days'` is valid relative to
 * today and nothing else. A hardcoded date here passes on the day the
 * fixtures were generated and starts failing later — which is exactly what
 * happened to the capped-promo test. These are computed the same way the
 * loader computes its shift, so the two cannot drift again.
 */
export function istInstant(hours: number, minutes = 0, at: Date = new Date()): string {
  const dayStart = Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  return new Date(dayStart + hours * 3_600_000 + minutes * 60_000).toISOString();
}

/** 12:00 IST today, so the night surcharge never applies unless asked for. */
export const middayIst = (): string => istInstant(12);

/** 23:30 IST today, inside the 23:00–05:00 night window. */
export const nightIst = (): string => istInstant(23, 30);
