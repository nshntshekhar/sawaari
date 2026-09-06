import { Module, forwardRef } from '@nestjs/common';
import { RATING_REPOSITORY } from '../../common/constants/tokens';
import { IRatingRepository } from '../../common/interfaces';
import { repositoryProvider } from '../../common/providers/repository.provider';
import { DriversModule } from '../drivers/drivers.module';
import { TripsModule } from '../trips/trips.module';
import { RatingsController } from './ratings.controller';
import { RatingsService } from './ratings.service';
import { MockRatingRepository } from './repositories/mock-rating.repository';
import { PostgresRatingRepository } from './repositories/postgres-rating.repository';

/**
 * Ratings need the trip repository (to check the trip completed and who was on
 * it) and TripsModule needs the rating repository (tips on the Earnings
 * screen). The cycle is real and small, so it is declared rather than worked
 * around by duplicating a repository.
 */
@Module({
  imports: [forwardRef(() => TripsModule), DriversModule],
  controllers: [RatingsController],
  providers: [
    ...repositoryProvider<IRatingRepository>(RATING_REPOSITORY, MockRatingRepository, PostgresRatingRepository),
    RatingsService,
  ],
  exports: [RatingsService, RATING_REPOSITORY],
})
export class RatingsModule {}
