import { AdminUser, Uuid } from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

/**
 * Console operators. Separate from `users` on purpose: a rider account and an
 * admin account are different things with different lifecycles, and the schema
 * keeps them in different tables.
 */
export interface IAdminRepository extends IDataSource<AdminUser, Uuid> {
  findByEmail(email: string): Promise<AdminUser | null>;

  /**
   * Returns the admin when the password matches and the account is active,
   * otherwise null. The hash never leaves the repository — the Postgres
   * implementation compares inside the database with pgcrypto's `crypt`, the
   * mock against its fixture.
   */
  verifyCredentials(email: string, password: string): Promise<AdminUser | null>;

  recordLogin(id: Uuid): Promise<void>;

  /** Every distinct city with trips, for an unscoped admin's city filter. */
  listCities(): Promise<string[]>;
}
