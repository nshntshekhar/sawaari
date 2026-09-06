import { Injectable } from '@nestjs/common';
import {
  Paginated,
  PostWalletTransactionInput,
  Uuid,
  Wallet,
  WalletOwnerType,
  WalletTransaction,
} from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import { toBool, toInt, toIsoRequired, toMoney, toText } from '../../../database/row-mappers';
import { IWalletRepository } from '../../../common/interfaces';

type Row = Record<string, unknown>;

@Injectable()
export class PostgresWalletRepository implements IWalletRepository {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: Uuid): Promise<Wallet | null> {
    const row = await this.db.queryOne<Row>(`SELECT * FROM wallets WHERE id = $1`, [id]);
    return row ? this.toWallet(row) : null;
  }

  async findByOwner(ownerType: WalletOwnerType, ownerId: Uuid): Promise<Wallet | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT * FROM wallets WHERE owner_type = $1 AND owner_id = $2`,
      [ownerType, ownerId],
    );
    return row ? this.toWallet(row) : null;
  }

  async ensureForOwner(ownerType: WalletOwnerType, ownerId: Uuid): Promise<Wallet> {
    const row = await this.db.queryOne<Row>(
      `INSERT INTO wallets (owner_type, owner_id) VALUES ($1, $2)
       ON CONFLICT (owner_type, owner_id) DO UPDATE SET owner_id = EXCLUDED.owner_id
       RETURNING *`,
      [ownerType, ownerId],
    );
    return this.toWallet(row as Row);
  }

  /**
   * balance_before and balance_after are passed as zeroes on purpose:
   * trg_wallet_txn_apply overwrites them after locking the wallet row, and it
   * is the only thing allowed to move the balance.
   *
   * `reference` is an idempotency key. The insert is not written with
   * ON CONFLICT DO NOTHING: the BEFORE trigger runs first, so the conflict
   * would discard the row but keep the balance change. Instead the trigger
   * itself rejects a duplicate reference, and a re-send returns the original
   * row unchanged.
   */
  async postTransaction(input: PostWalletTransactionInput): Promise<WalletTransaction> {
    if (input.reference) {
      const existing = await this.findByReference(input.reference);
      if (existing) return existing;
    }

    try {
      const row = await this.db.queryOne<Row>(
        `INSERT INTO wallet_transactions
           (wallet_id, type, category, amount, balance_before, balance_after, trip_id, payment_id, reference, description, metadata)
         VALUES ($1, $2, $3, $4, 0, 0, $5, $6, $7, $8, COALESCE($9::jsonb, '{}'::jsonb))
         RETURNING *`,
        [
          input.walletId,
          input.type,
          input.category,
          input.amount,
          input.tripId ?? null,
          input.paymentId ?? null,
          input.reference ?? null,
          input.description ?? null,
          input.metadata ? JSON.stringify(input.metadata) : null,
        ],
      );
      return this.toTransaction(row as Row);
    } catch (error) {
      // Lost a race on the same reference: the winner's row is the answer.
      if (input.reference && (error as { code?: string }).code === 'SAWAARI_DUPLICATE_REFERENCE') {
        const existing = await this.findByReference(input.reference);
        if (existing) return existing;
      }
      throw error;
    }
  }

  private async findByReference(reference: string): Promise<WalletTransaction | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT * FROM wallet_transactions WHERE reference = $1`,
      [reference],
    );
    return row ? this.toTransaction(row) : null;
  }

  async listTransactions(
    walletId: Uuid,
    page: number,
    pageSize: number,
  ): Promise<Paginated<WalletTransaction>> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM wallet_transactions WHERE wallet_id = $1
        ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [walletId, pageSize, (page - 1) * pageSize],
    );
    const countRow = await this.db.queryOne<Row>(
      `SELECT count(*)::int AS total FROM wallet_transactions WHERE wallet_id = $1`,
      [walletId],
    );
    const total = toInt(countRow?.total);

    return {
      items: rows.map((row) => this.toTransaction(row)),
      page,
      pageSize,
      total,
      totalPages: Math.max(Math.ceil(total / pageSize), 1),
    };
  }

  private toWallet(row: Row): Wallet {
    return {
      id: String(row.id),
      ownerType: row.owner_type as WalletOwnerType,
      ownerId: String(row.owner_id),
      balance: toMoney(row.balance),
      currency: String(row.currency),
      isLocked: toBool(row.is_locked),
      createdAt: toIsoRequired(row.created_at),
      updatedAt: toIsoRequired(row.updated_at),
    };
  }

  private toTransaction(row: Row): WalletTransaction {
    return {
      id: String(row.id),
      walletId: String(row.wallet_id),
      type: row.type as WalletTransaction['type'],
      category: row.category as WalletTransaction['category'],
      amount: toMoney(row.amount),
      balanceBefore: toMoney(row.balance_before),
      balanceAfter: toMoney(row.balance_after),
      tripId: toText(row.trip_id),
      paymentId: toText(row.payment_id),
      reference: toText(row.reference),
      description: toText(row.description),
      metadata: (row.metadata ?? {}) as Record<string, unknown>,
      createdAt: toIsoRequired(row.created_at),
    };
  }
}
