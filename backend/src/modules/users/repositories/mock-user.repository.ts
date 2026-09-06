import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CreateUserInput, UpdateUserInput, User, Uuid } from '@sawaari/shared';
import { IUserRepository } from '../../../common/interfaces';
import { DomainError } from '../../../common/errors/domain.error';
import { fixtureStore } from '../../../fixtures';

@Injectable()
export class MockUserRepository implements IUserRepository {
  private get store() {
    return fixtureStore();
  }

  async findById(id: Uuid): Promise<User | null> {
    return this.store.users.find((user) => user.id === id) ?? null;
  }

  async findAll(): Promise<User[]> {
    return [...this.store.users];
  }

  async findByPhone(phone: string): Promise<User | null> {
    return this.store.users.find((user) => user.phone === phone) ?? null;
  }

  async findByReferralCode(code: string): Promise<User | null> {
    return (
      this.store.users.find((user) => user.referralCode?.toLowerCase() === code.toLowerCase()) ?? null
    );
  }

  async create(input: CreateUserInput): Promise<User> {
    const now = new Date().toISOString();
    const referrer = input.referredByCode
      ? await this.findByReferralCode(input.referredByCode)
      : null;

    const user: User = {
      id: randomUUID(),
      fullName: input.fullName,
      phone: input.phone,
      email: input.email ?? null,
      profilePhotoUrl: null,
      preferredLanguage: input.preferredLanguage ?? 'en',
      city: input.city ?? null,
      homeAddress: null,
      homeLocation: null,
      workAddress: null,
      workLocation: null,
      defaultPaymentMethod: 'cash',
      referralCode: input.fullName.slice(0, 6).toUpperCase().replace(/\s/g, '') + '24',
      referredByUserId: referrer?.id ?? null,
      ratingAverage: 5,
      ratingCount: 0,
      totalTrips: 0,
      status: 'active',
      phoneVerifiedAt: null,
      emailVerifiedAt: null,
      lastActiveAt: now,
      createdAt: now,
      updatedAt: now,
    };
    this.store.users.push(user);
    return user;
  }

  async update(id: Uuid, input: UpdateUserInput): Promise<User> {
    const user = await this.findById(id);
    if (!user) throw DomainError.notFound('User', id);
    Object.assign(user, input, { updatedAt: new Date().toISOString() });
    return user;
  }

  async markPhoneVerified(id: Uuid): Promise<User> {
    const user = await this.findById(id);
    if (!user) throw DomainError.notFound('User', id);
    const now = new Date().toISOString();
    user.phoneVerifiedAt = now;
    user.lastActiveAt = now;
    user.updatedAt = now;
    return user;
  }
}
