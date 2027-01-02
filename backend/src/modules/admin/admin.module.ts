import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ADMIN_REPOSITORY } from '../../common/constants/tokens';
import { IAdminRepository } from '../../common/interfaces';
import { repositoryProvider } from '../../common/providers/repository.provider';
import { AppConfigModule } from '../../config/config.module';
import { AppConfig } from '../../config/configuration';
import { DispatchModule } from '../dispatch/dispatch.module';
import { DriversModule } from '../drivers/drivers.module';
import { TripsModule } from '../trips/trips.module';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { AdminDriversController } from './admin-drivers.controller';
import { AdminDriversService } from './admin-drivers.service';
import { AdminTripsController } from './admin-trips.controller';
import { AdminTripsService } from './admin-trips.service';
import { MockAdminRepository } from './repositories/mock-admin.repository';
import { PostgresAdminRepository } from './repositories/postgres-admin.repository';

/**
 * Everything the operations console talks to.
 *
 * Kept in its own module rather than bolted onto AuthModule and TripsModule
 * so the console's surface is one thing you can read, deploy behind its own
 * allowlist (OPS-17), and remove without touching the rider and driver apps.
 */
@Module({
  imports: [
    AppConfigModule,
    TripsModule,
    DriversModule,
    // For the trip detail screen's dispatch history: who was offered the ride.
    DispatchModule,
    JwtModule.registerAsync({
      imports: [AppConfigModule],
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({ secret: config.jwtSecret }),
    }),
  ],
  controllers: [AdminAuthController, AdminTripsController, AdminDriversController],
  providers: [
    ...repositoryProvider<IAdminRepository>(
      ADMIN_REPOSITORY,
      MockAdminRepository,
      PostgresAdminRepository,
    ),
    AdminAuthService,
    AdminTripsService,
    AdminDriversService,
  ],
  exports: [AdminAuthService, AdminTripsService, AdminDriversService, ADMIN_REPOSITORY],
})
export class AdminModule {}
