import { Injectable } from '@nestjs/common';
import { CreateUserInput, UpdateUserInput, User, Uuid } from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import {
  pointParam,
  selectPoint,
  toGeoPoint,
  toInt,
  toIso,
  toIsoRequired,
  toNumber,
  toText,
} from '../../../database/row-mappers';
import { DomainError } from '../../../common/errors/domain.error';
import { IUserRepository } from '../../../common/interfaces';

type Row = Record<string, unknown>;

const COLUMNS = `
  id, full_name, phone, email, profile_photo_url, preferred_language, city,
  home_address, ${selectPoint('home_location', 'home')},
  work_address, ${selectPoint('work_location', 'work')},
  default_payment_method, referral_code, referred_by_user_id, rating_average, rating_count,
  total_trips, status, phone_verified_at, email_verified_at, last_active_at, created_at, updated_at`;

@Injectable()
export class PostgresUserRepository implements IUserRepository {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: Uuid): Promise<User | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    return row ? this.toUser(row) : null;
  }

  async findAll(): Promise<User[]> {
    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM users WHERE deleted_at IS NULL ORDER BY created_at`,
    );
    return rows.map((row) => this.toUser(row));
  }

  async findByPhone(phone: string): Promise<User | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM users WHERE phone = $1 AND deleted_at IS NULL`,
      [phone],
    );
    return row ? this.toUser(row) : null;
  }

  async findByReferralCode(code: string): Promise<User | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM users WHERE upper(referral_code) = upper($1) AND deleted_at IS NULL`,
      [code],
    );
    return row ? this.toUser(row) : null;
  }

  async create(input: CreateUserInput): Promise<User> {
    const row = await this.db.queryOne<Row>(
      `INSERT INTO users (full_name, phone, email, preferred_language, city, referral_code, referred_by_user_id)
       VALUES ($1, $2, $3, COALESCE($4, 'en'), $5,
               upper(regexp_replace(left($1, 6), '\\s', '', 'g')) || '24',
               (SELECT id FROM users WHERE upper(referral_code) = upper($6)))
       RETURNING ${COLUMNS}`,
      [
        input.fullName,
        input.phone,
        input.email ?? null,
        input.preferredLanguage ?? null,
        input.city ?? null,
        input.referredByCode ?? null,
      ],
    );
    return this.toUser(row as Row);
  }

  async update(id: Uuid, input: UpdateUserInput): Promise<User> {
    const row = await this.db.queryOne<Row>(
      `UPDATE users SET
          full_name              = COALESCE($2, full_name),
          email                  = COALESCE($3, email),
          preferred_language     = COALESCE($4, preferred_language),
          city                   = COALESCE($5, city),
          home_address           = COALESCE($6, home_address),
          home_location          = COALESCE(
            CASE WHEN $7::float8 IS NULL THEN NULL ELSE ${pointParam(7, 8)} END, home_location),
          work_address           = COALESCE($9, work_address),
          work_location          = COALESCE(
            CASE WHEN $10::float8 IS NULL THEN NULL ELSE ${pointParam(10, 11)} END, work_location),
          default_payment_method = COALESCE($12, default_payment_method)
        WHERE id = $1 AND deleted_at IS NULL
        RETURNING ${COLUMNS}`,
      [
        id,
        input.fullName ?? null,
        input.email ?? null,
        input.preferredLanguage ?? null,
        input.city ?? null,
        input.homeAddress ?? null,
        input.homeLocation?.longitude ?? null,
        input.homeLocation?.latitude ?? null,
        input.workAddress ?? null,
        input.workLocation?.longitude ?? null,
        input.workLocation?.latitude ?? null,
        input.defaultPaymentMethod ?? null,
      ],
    );
    if (!row) throw DomainError.notFound('User', id);
    return this.toUser(row);
  }

  async markPhoneVerified(id: Uuid): Promise<User> {
    const row = await this.db.queryOne<Row>(
      `UPDATE users SET phone_verified_at = now(), last_active_at = now()
        WHERE id = $1 AND deleted_at IS NULL
        RETURNING ${COLUMNS}`,
      [id],
    );
    if (!row) throw DomainError.notFound('User', id);
    return this.toUser(row);
  }

  private toUser(row: Row): User {
    return {
      id: String(row.id),
      fullName: String(row.full_name),
      phone: String(row.phone),
      email: toText(row.email),
      profilePhotoUrl: toText(row.profile_photo_url),
      preferredLanguage: row.preferred_language as User['preferredLanguage'],
      city: toText(row.city),
      homeAddress: toText(row.home_address),
      homeLocation: toGeoPoint(row, 'home'),
      workAddress: toText(row.work_address),
      workLocation: toGeoPoint(row, 'work'),
      defaultPaymentMethod: row.default_payment_method as User['defaultPaymentMethod'],
      referralCode: toText(row.referral_code),
      referredByUserId: toText(row.referred_by_user_id),
      ratingAverage: toNumber(row.rating_average, 5),
      ratingCount: toInt(row.rating_count),
      totalTrips: toInt(row.total_trips),
      status: row.status as User['status'],
      phoneVerifiedAt: toIso(row.phone_verified_at),
      emailVerifiedAt: toIso(row.email_verified_at),
      lastActiveAt: toIso(row.last_active_at),
      createdAt: toIsoRequired(row.created_at),
      updatedAt: toIsoRequired(row.updated_at),
    };
  }
}
