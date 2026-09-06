import { CreateUserInput, UpdateUserInput, User, Uuid } from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

export interface IUserRepository extends IDataSource<User, Uuid> {
  findByPhone(phone: string): Promise<User | null>;
  findByReferralCode(code: string): Promise<User | null>;
  create(input: CreateUserInput): Promise<User>;
  update(id: Uuid, input: UpdateUserInput): Promise<User>;
  markPhoneVerified(id: Uuid): Promise<User>;
}
