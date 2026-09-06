import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  Paginated,
  PostWalletTransactionInput,
  round2,
  Uuid,
  Wallet,
  WalletOwnerType,
  WalletTransaction,
} from '@sawaari/shared';
import { DomainError } from '../../../common/errors/domain.error';
import { IWalletRepository } from '../../../common/interfaces';
import { fixtureStore } from '../../../fixtures';

/**
 * Reproduces trg_wallet_txn_apply: the balance only ever moves as the side
 * effect of appending a ledger row, overdrafts are refused, and every row
 * carries the balance before and after so the ledger is self-verifying.
 */
@Injectable()
export class MockWalletRepository implements IWalletRepository {
  private get store() {
    return fixtureStore();
  }

  async findById(id: Uuid): Promise<Wallet | null> {
    return this.store.wallets.find((wallet) => wallet.id === id) ?? null;
  }

  async findByOwner(ownerType: WalletOwnerType, ownerId: Uuid): Promise<Wallet | null> {
    return (
      this.store.wallets.find(
        (wallet) => wallet.ownerType === ownerType && wallet.ownerId === ownerId,
      ) ?? null
    );
  }

  async ensureForOwner(ownerType: WalletOwnerType, ownerId: Uuid): Promise<Wallet> {
    const existing = await this.findByOwner(ownerType, ownerId);
    if (existing) return existing;

    const now = new Date().toISOString();
    const wallet: Wallet = {
      id: randomUUID(),
      ownerType,
      ownerId,
      balance: 0,
      currency: 'INR',
      isLocked: false,
      createdAt: now,
      updatedAt: now,
    };
    this.store.wallets.push(wallet);
    return wallet;
  }

  async postTransaction(input: PostWalletTransactionInput): Promise<WalletTransaction> {
    const wallet = await this.findById(input.walletId);
    if (!wallet) {
      throw new DomainError('SAWAARI_WALLET_NOT_FOUND', `Wallet ${input.walletId} does not exist`, 404);
    }
    if (wallet.isLocked) {
      throw new DomainError('SAWAARI_WALLET_LOCKED', `Wallet ${wallet.id} is locked`, 409);
    }
    if (input.reference) {
      const duplicate = this.store.walletTransactions.find(
        (txn) => txn.reference === input.reference,
      );
      if (duplicate) return duplicate; // idempotent by reference, as the unique index is
    }
    if (input.type === 'debit' && wallet.balance < input.amount) {
      throw DomainError.insufficientBalance(wallet.id, wallet.balance, input.amount);
    }

    const balanceBefore = wallet.balance;
    const balanceAfter = round2(
      input.type === 'credit' ? balanceBefore + input.amount : balanceBefore - input.amount,
    );

    const transaction: WalletTransaction = {
      id: randomUUID(),
      walletId: wallet.id,
      type: input.type,
      category: input.category,
      amount: round2(input.amount),
      balanceBefore,
      balanceAfter,
      tripId: input.tripId ?? null,
      paymentId: input.paymentId ?? null,
      reference: input.reference ?? null,
      description: input.description ?? null,
      metadata: input.metadata ?? {},
      createdAt: new Date().toISOString(),
    };

    this.store.walletTransactions.push(transaction);
    wallet.balance = balanceAfter;
    wallet.updatedAt = transaction.createdAt;
    return transaction;
  }

  async listTransactions(
    walletId: Uuid,
    page: number,
    pageSize: number,
  ): Promise<Paginated<WalletTransaction>> {
    const matched = this.store.walletTransactions
      .filter((txn) => txn.walletId === walletId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    return {
      items: matched.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: matched.length,
      totalPages: Math.max(Math.ceil(matched.length / pageSize), 1),
    };
  }
}
