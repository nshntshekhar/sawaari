import {
  Paginated,
  PostWalletTransactionInput,
  Uuid,
  Wallet,
  WalletOwnerType,
  WalletTransaction,
} from '@sawaari/shared';

export interface IWalletRepository {
  findById(id: Uuid): Promise<Wallet | null>;
  findByOwner(ownerType: WalletOwnerType, ownerId: Uuid): Promise<Wallet | null>;
  ensureForOwner(ownerType: WalletOwnerType, ownerId: Uuid): Promise<Wallet>;
  /**
   * Appends a ledger row and moves the balance atomically. Refuses overdrafts
   * and locked wallets, exactly as trg_wallet_txn_apply does.
   */
  postTransaction(input: PostWalletTransactionInput): Promise<WalletTransaction>;
  listTransactions(walletId: Uuid, page: number, pageSize: number): Promise<Paginated<WalletTransaction>>;
}
