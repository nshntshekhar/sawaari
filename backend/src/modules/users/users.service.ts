import { Inject, Injectable } from '@nestjs/common';
import { SavedPlace, UpdateUserInput, User, UserSummary, Uuid } from '@sawaari/shared';
import { USER_REPOSITORY } from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import { IUserRepository } from '../../common/interfaces';

@Injectable()
export class UsersService {
  constructor(@Inject(USER_REPOSITORY) private readonly users: IUserRepository) {}

  async findOne(id: Uuid): Promise<User> {
    const user = await this.users.findById(id);
    if (!user) throw DomainError.notFound('User', id);
    return user;
  }

  async findByPhone(phone: string): Promise<User | null> {
    return this.users.findByPhone(phone);
  }

  async summary(id: Uuid): Promise<UserSummary> {
    const user = await this.findOne(id);
    return {
      id: user.id,
      fullName: user.fullName,
      phone: user.phone,
      profilePhotoUrl: user.profilePhotoUrl,
      ratingAverage: user.ratingAverage,
    };
  }

  async update(id: Uuid, input: UpdateUserInput): Promise<User> {
    await this.findOne(id);
    return this.users.update(id, input);
  }

  /** The Home and Work chips on the rider Home screen. */
  async savedPlaces(id: Uuid): Promise<SavedPlace[]> {
    const user = await this.findOne(id);
    const places: SavedPlace[] = [];
    if (user.homeAddress && user.homeLocation) {
      places.push({ label: 'home', address: user.homeAddress, location: user.homeLocation });
    }
    if (user.workAddress && user.workLocation) {
      places.push({ label: 'work', address: user.workAddress, location: user.workLocation });
    }
    return places;
  }
}
