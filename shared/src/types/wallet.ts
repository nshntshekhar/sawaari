import type { IsoDateTime, Money, Uuid } from './common';
import type { WalletOwnerType, WalletTxnCategory, WalletTxnType } from './enums';

/** public.wallets. `balance` is derived; only the ledger trigger moves it. */
export interface Wallet {
  id: Uuid;
  ownerType: WalletOwnerType;
  /** users.id for a rider, drivers.id for a driver. */
  ownerId: Uuid;
  balance: Money;
  currency: string;
  isLocked: boolean;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** public.wallet_transactions — append-only. */
export interface WalletTransaction {
  id: Uuid;
  walletId: Uuid;
  type: WalletTxnType;
  category: WalletTxnCategory;
  amount: Money;
  balanceBefore: Money;
  balanceAfter: Money;
  tripId: Uuid | null;
  paymentId: Uuid | null;
  reference: string | null;
  description: string | null;
  metadata: Record<string, unknown>;
  createdAt: IsoDateTime;
}

export interface PostWalletTransactionInput {
  walletId: Uuid;
  type: WalletTxnType;
  category: WalletTxnCategory;
  amount: Money;
  tripId?: Uuid | null;
  paymentId?: Uuid | null;
  /** Idempotency key. A repeat with the same reference is rejected. */
  reference?: string | null;
  description?: string | null;
  metadata?: Record<string, unknown>;
}

export interface TopUpWalletInput {
  amount: Money;
  reference: string;
  description?: string;
}
