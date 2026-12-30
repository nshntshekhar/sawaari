import { Module, forwardRef } from '@nestjs/common';
import { OFFER_REPOSITORY } from '../../common/constants/tokens';
import { IOfferRepository } from '../../common/interfaces';
import { repositoryProvider } from '../../common/providers/repository.provider';
import { DriversModule } from '../drivers/drivers.module';
import { TripsModule } from '../trips/trips.module';
import { DispatchController } from './dispatch.controller';
import { DispatchScheduler } from './dispatch.scheduler';
import { DispatchService } from './dispatch.service';
import { MockOfferRepository } from './repositories/mock-offer.repository';
import { PostgresOfferRepository } from './repositories/postgres-offer.repository';

/**
 * Dispatch (DSP-01).
 *
 * forwardRef on TripsModule because booking a ride asks dispatch to find a
 * driver, and dispatch asks the trip repository to accept one.
 */
@Module({
  imports: [forwardRef(() => TripsModule), DriversModule],
  controllers: [DispatchController],
  providers: [
    ...repositoryProvider<IOfferRepository>(
      OFFER_REPOSITORY,
      MockOfferRepository,
      PostgresOfferRepository,
    ),
    DispatchService,
    DispatchScheduler,
  ],
  exports: [DispatchService, OFFER_REPOSITORY],
})
export class DispatchModule {}
