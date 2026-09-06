import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from './env.validation';

/**
 * Typed access to configuration. Nothing outside this class reads
 * `process.env`, so there is one place to look when a value is wrong.
 */
@Injectable()
export class AppConfig {
  constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {}

  private get<K extends keyof EnvironmentVariables>(key: K): EnvironmentVariables[K] {
    return this.config.get(key, { infer: true });
  }

  get nodeEnv(): EnvironmentVariables['NODE_ENV'] {
    return this.get('NODE_ENV');
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }

  get port(): number {
    return this.get('PORT');
  }

  get apiPrefix(): string {
    return this.get('API_PREFIX');
  }

  /** The one switch between mock and live data. */
  get useMockData(): boolean {
    return this.get('USE_MOCK_DATA');
  }

  get databaseUrl(): string {
    return this.get('DATABASE_URL');
  }

  get databaseSsl(): boolean {
    return this.get('DATABASE_SSL');
  }

  get databasePoolMax(): number {
    return this.get('DATABASE_POOL_MAX');
  }

  get jwtSecret(): string {
    return this.get('JWT_SECRET');
  }

  get jwtAccessExpiresIn(): string {
    return this.get('JWT_ACCESS_EXPIRES_IN');
  }

  get jwtRefreshSecret(): string {
    return this.get('JWT_REFRESH_SECRET');
  }

  get jwtRefreshExpiresIn(): string {
    return this.get('JWT_REFRESH_EXPIRES_IN');
  }

  get corsOrigins(): string[] {
    return this.get('CORS_ORIGINS')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
  }

  get throttleAuth(): { limit: number; ttlSeconds: number } {
    return { limit: this.get('THROTTLE_AUTH_LIMIT'), ttlSeconds: this.get('THROTTLE_AUTH_TTL_SECONDS') };
  }

  get throttleGlobal(): { limit: number; ttlSeconds: number } {
    return {
      limit: this.get('THROTTLE_GLOBAL_LIMIT'),
      ttlSeconds: this.get('THROTTLE_GLOBAL_TTL_SECONDS'),
    };
  }

  get logLevel(): string {
    return this.get('LOG_LEVEL');
  }

  get logPretty(): boolean {
    return this.get('LOG_PRETTY');
  }

  get swaggerEnabled(): boolean {
    return this.get('SWAGGER_ENABLED');
  }
}
