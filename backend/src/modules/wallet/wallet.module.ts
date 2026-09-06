import { Module } from '@nestjs/common';
import { WALLET_REPOSITORY } from '../../common/constants/tokens';
import { IWalletRepository } from '../../common/interfaces';
import { repositoryProvider } from '../../common/providers/repository.provider';
import { MockWalletRepository } from './repositories/mock-wallet.repository';
import { PostgresWalletRepository } from './repositories/postgres-wallet.repository';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';

@Module({
  controllers: [WalletController],
  providers: [
    ...repositoryProvider<IWalletRepository>(WALLET_REPOSITORY, MockWalletRepository, PostgresWalletRepository),
    WalletService,
  ],
  exports: [WalletService, WALLET_REPOSITORY],
})
export class WalletModule {}
