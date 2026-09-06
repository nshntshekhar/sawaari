import { Inject, Injectable } from '@nestjs/common';
import {
  JwtPayload,
  Paginated,
  PostWalletTransactionInput,
  Uuid,
  Wallet,
  WalletTransaction,
} from '@sawaari/shared';
import { WALLET_REPOSITORY } from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import { IWalletRepository } from '../../common/interfaces';
import { TopUpWalletDto } from './dto/wallet.dto';

@Injectable()
export class WalletService {
  constructor(@Inject(WALLET_REPOSITORY) private readonly wallets: IWalletRepository) {}

  /**
   * A rider's wallet is keyed by users.id; a driver's by drivers.id. That split
   * comes from the schema and is why the JWT carries driverId separately.
   */
  async forCaller(caller: JwtPayload): Promise<Wallet> {
    return caller.role === 'driver' && caller.driverId
      ? this.wallets.ensureForOwner('driver', caller.driverId)
      : this.wallets.ensureForOwner('rider', caller.sub);
  }

  async topUp(caller: JwtPayload, dto: TopUpWalletDto): Promise<WalletTransaction> {
    const wallet = await this.forCaller(caller);
    return this.wallets.postTransaction({
      walletId: wallet.id,
      type: 'credit',
      category: 'topup',
      amount: dto.amount,
      reference: dto.reference,
      description: dto.description ?? 'Wallet top-up',
    });
  }

  async transactions(caller: JwtPayload, page: number, pageSize: number): Promise<Paginated<WalletTransaction>> {
    const wallet = await this.forCaller(caller);
    return this.wallets.listTransactions(wallet.id, page, pageSize);
  }

  /** Used by the trip flow to settle commission and earnings. */
  async post(input: PostWalletTransactionInput): Promise<WalletTransaction> {
    return this.wallets.postTransaction(input);
  }

  async findById(id: Uuid): Promise<Wallet> {
    const wallet = await this.wallets.findById(id);
    if (!wallet) throw DomainError.notFound('Wallet', id);
    return wallet;
  }
}
