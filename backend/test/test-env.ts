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
