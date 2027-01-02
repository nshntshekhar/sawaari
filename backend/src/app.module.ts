import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, Reflector } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';

import { AUTH_RATE_LIMITED_KEY } from './common/decorators/auth-rate-limited.decorator';
import { AdminPermissionsGuard } from './common/guards/admin-permissions.guard';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { AppConfigModule } from './config/config.module';
import { AppConfig } from './config/configuration';
import { validateEnv } from './config/env.validation';
import { DatabaseModule } from './database/database.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuthModule } from './modules/auth/auth.module';
import { DriversModule } from './modules/drivers/drivers.module';
import { HealthModule } from './modules/health/health.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { RatingsModule } from './modules/ratings/ratings.module';
import { TripsModule } from './modules/trips/trips.module';
import { UsersModule } from './modules/users/users.module';
import { VehiclesModule } from './modules/vehicles/vehicles.module';
import { DispatchModule } from './modules/dispatch/dispatch.module';
import { SosModule } from './modules/sos/sos.module';
import { WalletModule } from './modules/wallet/wallet.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // Fails the process on a missing or malformed variable, before any
      // request is served. See backend/.env.example.
      validate: validateEnv,
    }),

    AppConfigModule,

    LoggerModule.forRootAsync({
      imports: [AppConfigModule],
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        pinoHttp: {
          level: config.logLevel,
          transport: config.logPretty
            ? { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss' } }
            : undefined,
          // Never let a token or a phone number into the log stream.
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.body.otp',
              'req.body.phone',
              'res.headers["set-cookie"]',
            ],
            censor: '[redacted]',
          },
          autoLogging: { ignore: (req) => req.url === '/health' },
        },
      }),
    }),

    ThrottlerModule.forRootAsync({
      imports: [AppConfigModule],
      inject: [AppConfig],
      useFactory: (config: AppConfig) => {
        // Every throttler registered here applies to every route. The auth
        // bucket is deliberately small — five password attempts a minute —
        // so it must be skipped unless a route asks for it with
        // @AuthRateLimited(), or the whole API inherits that limit.
        const reflector = new Reflector();

        return [
          {
            name: 'global',
            ttl: config.throttleGlobal.ttlSeconds * 1000,
            limit: config.throttleGlobal.limit,
          },
          {
            name: 'auth',
            ttl: config.throttleAuth.ttlSeconds * 1000,
            limit: config.throttleAuth.limit,
            skipIf: (context) =>
              reflector.getAllAndOverride<boolean>(AUTH_RATE_LIMITED_KEY, [
                context.getHandler(),
                context.getClass(),
              ]) !== true,
          },
        ];
      },
    }),

    DatabaseModule,
    HealthModule,
    AuthModule,
    UsersModule,
    DriversModule,
    VehiclesModule,
    PricingModule,
    TripsModule,
    RatingsModule,
    WalletModule,
    DispatchModule,
    SosModule,
    AdminModule,
  ],
  providers: [
    // Order matters: throttle, then authenticate, then authorise.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    // Console routes only: no-ops unless @RequireAdminPermissions is present.
    { provide: APP_GUARD, useClass: AdminPermissionsGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule {}
