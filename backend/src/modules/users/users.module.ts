import { Module } from '@nestjs/common';
import { USER_REPOSITORY } from '../../common/constants/tokens';
import { IUserRepository } from '../../common/interfaces';
import { repositoryProvider } from '../../common/providers/repository.provider';
import { MockUserRepository } from './repositories/mock-user.repository';
import { PostgresUserRepository } from './repositories/postgres-user.repository';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController],
  providers: [
    ...repositoryProvider<IUserRepository>(USER_REPOSITORY, MockUserRepository, PostgresUserRepository),
    UsersService,
  ],
  exports: [UsersService, USER_REPOSITORY],
})
export class UsersModule {}
