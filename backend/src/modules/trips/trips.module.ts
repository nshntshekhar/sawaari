import { Module, forwardRef } from '@nestjs/common';
import {
  RIDE_REQUEST_REPOSITORY,
  TRIP_REPOSITORY,
} from '../../common/constants/tokens';
import { IRideRequestRepository, ITripRepository } from '../../common/interfaces';
import { repositoryProvider } from '../../common/providers/repository.provider';
import { DispatchModule } from '../dispatch/dispatch.module';
import { DriversModule } from '../drivers/drivers.module';
import { PricingModule } from '../pricing/pricing.module';
import { RatingsModule } from '../ratings/ratings.module';
import { EarningsService } from './earnings.service';
import { MockRideRequestRepository } from './repositories/mock-ride-request.repository';
import { MockTripRepository } from './repositories/mock-trip.repository';
import { PostgresRideRequestRepository } from './repositories/postgres-ride-request.repository';
import { PostgresTripRepository } from './repositories/postgres-trip.repository';
import { TripsController } from './trips.controller';
import { TripsService } from './trips.service';

@Module({
  imports: [
    PricingModule,
    DriversModule,
    forwardRef(() => RatingsModule),
    forwardRef(() => DispatchModule),
  ],
  controllers: [TripsController],
  providers: [
    ...repositoryProvider<ITripRepository>(TRIP_REPOSITORY, MockTripRepository, PostgresTripRepository),
    ...repositoryProvider<IRideRequestRepository>(
      RIDE_REQUEST_REPOSITORY,
      MockRideRequestRepository,
      PostgresRideRequestRepository,
    ),
    TripsService,
    EarningsService,
  ],
  exports: [TripsService, EarningsService, TRIP_REPOSITORY, RIDE_REQUEST_REPOSITORY],
})
export class TripsModule {}
