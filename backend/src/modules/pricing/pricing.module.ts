import { Module } from '@nestjs/common';
import { PRICING_REPOSITORY } from '../../common/constants/tokens';
import { IPricingRepository } from '../../common/interfaces';
import { repositoryProvider } from '../../common/providers/repository.provider';
import { AppConfig } from '../../config/configuration';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { PricingController } from './pricing.controller';
import { PricingService } from './pricing.service';
import { MockPricingRepository } from './repositories/mock-pricing.repository';
import { PostgresPricingRepository } from './repositories/postgres-pricing.repository';
import { HaversineRouteEstimator } from './route/haversine-route.estimator';
import { MockRouteEstimator } from './route/mock-route.estimator';
import { ROUTE_ESTIMATOR } from './route/route-estimator.interface';

@Module({
  imports: [VehiclesModule],
  controllers: [PricingController],
  providers: [
    ...repositoryProvider<IPricingRepository>(PRICING_REPOSITORY, MockPricingRepository, PostgresPricingRepository),
    MockRouteEstimator,
    HaversineRouteEstimator,
    {
      provide: ROUTE_ESTIMATOR,
      useFactory: (config: AppConfig, mock: MockRouteEstimator, live: HaversineRouteEstimator) =>
        config.useMockData ? mock : live,
      inject: [AppConfig, MockRouteEstimator, HaversineRouteEstimator],
    },
    PricingService,
  ],
  exports: [PricingService, PRICING_REPOSITORY],
})
export class PricingModule {}
