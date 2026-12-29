import { Injectable } from '@nestjs/common';
import { AdminUser, Uuid } from '@sawaari/shared';
import { IAdminRepository } from '../../../common/interfaces';
import { fixtureStore } from '../../../fixtures';

/**
 * The one password every seeded console account shares.
 *
 * database/seed_data.sql writes `crypt('Sawaari@123', gen_salt('bf'))` for all
 * five demo admins, so the mock can compare against the plaintext and stay
 * truthful to the real thing: the same five emails, the same password, the
 * same roles and city scopes. Real hashes are only ever compared inside
 * Postgres — see PostgresAdminRepository.
 */
export const MOCK_ADMIN_PASSWORD = 'Sawaari@123';

@Injectable()
export class MockAdminRepository implements IAdminRepository {
  private get store(): ReturnType<typeof fixtureStore> {
    return fixtureStore();
  }

  async findById(id: Uuid): Promise<AdminUser | null> {
    return this.store.adminUsers.find((admin) => admin.id === id) ?? null;
  }

  async findAll(): Promise<AdminUser[]> {
    return [...this.store.adminUsers];
  }

  async findByEmail(email: string): Promise<AdminUser | null> {
    // admin_users.email is citext, so the real lookup is case-insensitive too.
    const needle = email.trim().toLowerCase();
    return this.store.adminUsers.find((admin) => admin.email.toLowerCase() === needle) ?? null;
  }

  async verifyCredentials(email: string, password: string): Promise<AdminUser | null> {
    const admin = await this.findByEmail(email);
    if (!admin || !admin.isActive) return null;
    return password === MOCK_ADMIN_PASSWORD ? admin : null;
  }

  async recordLogin(id: Uuid): Promise<void> {
    const admin = this.store.adminUsers.find((row) => row.id === id);
    if (admin) admin.lastLoginAt = new Date().toISOString();
  }

  async listCities(): Promise<string[]> {
    return [...new Set(this.store.trips.map((trip) => trip.city))].sort();
  }
}
