import { Module } from '@nestjs/common';
import { VEHICLE_REPOSITORY } from '../../common/constants/tokens';
import { IVehicleRepository } from '../../common/interfaces';
import { repositoryProvider } from '../../common/providers/repository.provider';
import { MockVehicleRepository } from './repositories/mock-vehicle.repository';
import { PostgresVehicleRepository } from './repositories/postgres-vehicle.repository';
import { VehiclesController } from './vehicles.controller';
import { VehiclesService } from './vehicles.service';

@Module({
  controllers: [VehiclesController],
  providers: [
    ...repositoryProvider<IVehicleRepository>(VEHICLE_REPOSITORY, MockVehicleRepository, PostgresVehicleRepository),
    VehiclesService,
  ],
  exports: [VehiclesService, VEHICLE_REPOSITORY],
})
export class VehiclesModule {}
