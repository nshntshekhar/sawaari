/**
 * The app's environment, read once and validated.
 *
 * Expo inlines EXPO_PUBLIC_* into the bundle at build time, so these must be
 * read as literal `process.env.EXPO_PUBLIC_X` expressions — a computed lookup
 * would come back undefined in a release build.
 */

export interface AppEnv {
  useMockData: boolean;
  apiBaseUrl: string;
  apiTimeoutMs: number;
  defaultCity: string;
}

const toBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
};

const toInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

function readEnv(): AppEnv {
  const useMockData = toBoolean(process.env.EXPO_PUBLIC_USE_MOCK_DATA, true);
  const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? '';

  // Fail loudly at startup rather than with a confusing network error on the
  // third screen. See mobile/.env.example.
  if (!useMockData && !apiBaseUrl) {
    throw new Error(
      'EXPO_PUBLIC_API_BASE_URL is required when EXPO_PUBLIC_USE_MOCK_DATA is false. ' +
        'See mobile/.env.example.',
    );
  }
  if (apiBaseUrl && !/^https?:\/\//.test(apiBaseUrl)) {
    throw new Error(`EXPO_PUBLIC_API_BASE_URL must start with http:// or https:// (got "${apiBaseUrl}")`);
  }

  return {
    useMockData,
    apiBaseUrl,
    apiTimeoutMs: toInt(process.env.EXPO_PUBLIC_API_TIMEOUT_MS, 15000),
    defaultCity: process.env.EXPO_PUBLIC_DEFAULT_CITY ?? 'Patna',
  };
}

export const env: AppEnv = readEnv();
