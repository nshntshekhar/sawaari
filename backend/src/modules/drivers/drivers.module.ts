import { Module } from '@nestjs/common';
import { DRIVER_REPOSITORY } from '../../common/constants/tokens';
import { IDriverRepository } from '../../common/interfaces';
import { repositoryProvider } from '../../common/providers/repository.provider';
import { DriversController } from './drivers.controller';
import { DriversService } from './drivers.service';
import { MockDriverRepository } from './repositories/mock-driver.repository';
import { PostgresDriverRepository } from './repositories/postgres-driver.repository';

@Module({
  controllers: [DriversController],
  providers: [
    ...repositoryProvider<IDriverRepository>(DRIVER_REPOSITORY, MockDriverRepository, PostgresDriverRepository),
    DriversService,
  ],
  exports: [DriversService, DRIVER_REPOSITORY],
})
export class DriversModule {}
