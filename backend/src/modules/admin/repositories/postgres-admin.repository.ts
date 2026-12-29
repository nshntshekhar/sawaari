import { Injectable } from '@nestjs/common';
import { AdminUser, Uuid } from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import {
  toBool,
  toIso,
  toIsoRequired,
  toNullableStringArray,
  toText,
} from '../../../database/row-mappers';
import { IAdminRepository } from '../../../common/interfaces';

type Row = Record<string, unknown>;

const COLUMNS = `
  a.id, a.full_name, a.email::text AS email, a.phone, a.role, a.city_scope,
  a.is_active, a.last_login_at, a.created_at`;

/**
 * admin_users as it really is.
 *
 * The password hash never crosses into Node. pgcrypto's `crypt(candidate,
 * password_hash)` re-derives the bcrypt hash using the stored salt and
 * compares inside the database, which is also how seed_data.sql wrote it.
 */
@Injectable()
export class PostgresAdminRepository implements IAdminRepository {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: Uuid): Promise<AdminUser | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM admin_users a WHERE a.id = $1`,
      [id],
    );
    return row ? this.toAdmin(row) : null;
  }

  async findAll(): Promise<AdminUser[]> {
    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM admin_users a ORDER BY a.full_name`,
    );
    return rows.map((row) => this.toAdmin(row));
  }

  async findByEmail(email: string): Promise<AdminUser | null> {
    // email is citext: the index handles the case-insensitive match.
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM admin_users a WHERE a.email = $1`,
      [email.trim()],
    );
    return row ? this.toAdmin(row) : null;
  }

  async verifyCredentials(email: string, password: string): Promise<AdminUser | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS}
         FROM admin_users a
        WHERE a.email = $1
          AND a.is_active
          AND a.password_hash = crypt($2, a.password_hash)`,
      [email.trim(), password],
    );
    return row ? this.toAdmin(row) : null;
  }

  async recordLogin(id: Uuid): Promise<void> {
    await this.db.query(`UPDATE admin_users SET last_login_at = now() WHERE id = $1`, [id]);
  }

  async listCities(): Promise<string[]> {
    const rows = await this.db.query<Row>(
      `SELECT DISTINCT city FROM fare_rules WHERE is_active ORDER BY city`,
    );
    return rows.map((row) => String(row.city));
  }

  private toAdmin(row: Row): AdminUser {
    return {
      id: String(row.id),
      fullName: String(row.full_name),
      email: String(row.email),
      phone: toText(row.phone),
      role: row.role as AdminUser['role'],
      cityScope: toNullableStringArray(row.city_scope),
      isActive: toBool(row.is_active),
      lastLoginAt: toIso(row.last_login_at),
      createdAt: toIsoRequired(row.created_at),
    };
  }
}
