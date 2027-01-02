import { Module } from '@nestjs/common';
import { SOS_REPOSITORY } from '../../common/constants/tokens';
import { ISosRepository } from '../../common/interfaces';
import { repositoryProvider } from '../../common/providers/repository.provider';
import { AdminModule } from '../admin/admin.module';
import { AdminSosController } from './admin-sos.controller';
import { AdminSosService } from './admin-sos.service';
import { MockSosRepository } from './repositories/mock-sos.repository';
import { PostgresSosRepository } from './repositories/postgres-sos.repository';

/**
 * The panic button (OPS-07).
 *
 * Its own module rather than another controller inside AdminModule: the
 * rider and driver apps will need to raise an alert too, and that endpoint
 * belongs next to this repository rather than inside the console's module.
 * Imports AdminModule for ADMIN_REPOSITORY, which resolves the operator's
 * visible cities.
 */
@Module({
  imports: [AdminModule],
  controllers: [AdminSosController],
  providers: [
    ...repositoryProvider<ISosRepository>(SOS_REPOSITORY, MockSosRepository, PostgresSosRepository),
    AdminSosService,
  ],
  exports: [AdminSosService, SOS_REPOSITORY],
})
export class SosModule {}
