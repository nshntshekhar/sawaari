import { Provider, Type } from '@nestjs/common';
import { AppConfig } from '../../config/configuration';

/**
 * Binds a repository token to either the mock or the Postgres implementation,
 * decided once from validated configuration.
 *
 * Both classes are constructed — they are cheap, and DatabaseService does not
 * open a pool while USE_MOCK_DATA is on — but only one is ever injected. This
 * is the single place in the codebase that knows both implementations exist.
 */
export function repositoryProvider<T>(
  token: string,
  MockImplementation: Type<T>,
  PostgresImplementation: Type<T>,
): Provider[] {
  return [
    MockImplementation,
    PostgresImplementation,
    {
      provide: token,
      useFactory: (config: AppConfig, mock: T, postgres: T): T =>
        config.useMockData ? mock : postgres,
      inject: [AppConfig, MockImplementation, PostgresImplementation],
    },
  ];
}
