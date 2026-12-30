import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AdminDriver,
  AdminDriverBoard,
  AdminDriverQuery,
  JwtPayload,
  MAX_REJECTION_REASON_LENGTH,
  MIN_REJECTION_REASON_LENGTH,
  Uuid,
  adminCanSeeCity,
} from '@sawaari/shared';
import { ADMIN_REPOSITORY, DRIVER_REPOSITORY } from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import { IAdminRepository, IDriverRepository } from '../../common/interfaces';

/**
 * The verification queue.
 *
 * Approving a driver is the first thing this console does that changes
 * anything, so two rules are enforced here rather than left to the screen:
 * an operator only ever sees and decides drivers in their own cities, and a
 * rejection has to carry a reason the driver can act on.
 */
@Injectable()
export class AdminDriversService {
  private readonly logger = new Logger(AdminDriversService.name);

  constructor(
    @Inject(DRIVER_REPOSITORY) private readonly drivers: IDriverRepository,
    @Inject(ADMIN_REPOSITORY) private readonly admins: IAdminRepository,
  ) {}

  async board(caller: JwtPayload, query: AdminDriverQuery): Promise<AdminDriverBoard> {
    const cities = this.resolveCities(caller, query.cities);
    const [page, counts, visibleCities] = await Promise.all([
      this.drivers.findManyForAdmin({ ...query, cities }),
      this.drivers.countByVerificationStatus(cities),
      this.visibleCities(caller),
    ]);

    return {
      drivers: page.items,
      counts,
      cities: visibleCities,
      page: page.page,
      pageSize: page.pageSize,
      total: page.total,
      totalPages: page.totalPages,
    };
  }

  async findOne(caller: JwtPayload, id: Uuid): Promise<AdminDriver> {
    const driver = await this.drivers.findOneForAdmin(id);
    if (!driver) throw DomainError.notFound('Driver', id);
    this.assertCityVisible(caller, driver.city);
    return driver;
  }

  async approve(caller: JwtPayload, id: Uuid): Promise<AdminDriver> {
    // Read first, so a driver outside the operator's cities is refused before
    // anything is written rather than after.
    const before = await this.findOne(caller, id);

    if (before.verificationStatus === 'verified') return before;

    // A hard block, not a warning. An expired licence is the one thing this
    // queue exists to catch, and an operator clicking through a list should
    // not be able to approve one by not reading carefully.
    const blocking = before.documents.filter((document) => document.status === 'expired');
    if (blocking.length > 0) {
      throw DomainError.forbidden(
        `Cannot verify: ${blocking.map((document) => document.label).join(', ')} ` +
          `${blocking.length === 1 ? 'has' : 'have'} expired. Ask the driver to re-submit.`,
      );
    }

    const after = await this.drivers.approve(id, { adminId: caller.sub });
    this.logger.log(
      { driverId: id, adminId: caller.sub, adminRole: caller.adminRole },
      'Driver verified',
    );
    return after;
  }

  async reject(caller: JwtPayload, id: Uuid, reason: string): Promise<AdminDriver> {
    await this.findOne(caller, id);

    const trimmed = reason.trim();
    if (trimmed.length < MIN_REJECTION_REASON_LENGTH) {
      throw new DomainError(
        'SAWAARI_FORBIDDEN',
        `A rejection reason must be at least ${MIN_REJECTION_REASON_LENGTH} characters — the ` +
          'driver is shown it, so it has to say what to fix.',
        400,
      );
    }

    const after = await this.drivers.reject(
      id,
      trimmed.slice(0, MAX_REJECTION_REASON_LENGTH),
      { adminId: caller.sub },
    );
    this.logger.log({ driverId: id, adminId: caller.sub }, 'Driver verification rejected');
    return after;
  }

  private async visibleCities(caller: JwtPayload): Promise<string[]> {
    const scope = caller.cityScope;
    if (scope && scope.length > 0) return [...scope].sort();
    return this.admins.listCities();
  }

  private resolveCities(caller: JwtPayload, requested?: string[]): string[] | undefined {
    const scope = caller.cityScope;
    if (!requested || requested.length === 0) {
      return scope && scope.length > 0 ? [...scope] : undefined;
    }
    for (const city of requested) this.assertCityVisible(caller, city);
    return requested;
  }

  private assertCityVisible(caller: JwtPayload, city: string): void {
    if (!adminCanSeeCity(caller.cityScope, city)) {
      throw DomainError.forbidden(`Your account does not cover ${city}.`);
    }
  }
}
