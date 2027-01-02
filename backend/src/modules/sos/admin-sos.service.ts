import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AdminSosAlert,
  AdminSosBoard,
  AdminSosQuery,
  JwtPayload,
  ResolveSosInput,
  Uuid,
  adminCanSeeCity,
} from '@sawaari/shared';
import { ADMIN_REPOSITORY, SOS_REPOSITORY } from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import { IAdminRepository, ISosRepository } from '../../common/interfaces';

/**
 * The panic button, from the operator's side.
 *
 * Two things here that the rest of the console does differently, both on
 * purpose:
 *
 * An alert raised outside a ride has no city, so a city-scoped operator would
 * never see it. For a trip board that is correct; for an alarm it is not —
 * nobody is a worse outcome than the wrong person. Unattributable alerts go to
 * everyone.
 *
 * And every answered alert is logged at warn, with the operator named. The
 * audit trigger already records it in the database, but an alarm is the thing
 * somebody reconstructs from logs at two in the morning, and a log line is
 * quicker to reach than a query.
 */
@Injectable()
export class AdminSosService {
  private readonly logger = new Logger(AdminSosService.name);

  constructor(
    @Inject(SOS_REPOSITORY) private readonly sos: ISosRepository,
    @Inject(ADMIN_REPOSITORY) private readonly admins: IAdminRepository,
  ) {}

  async board(caller: JwtPayload, query: AdminSosQuery): Promise<AdminSosBoard> {
    const cities = this.resolveCities(caller, query.cities);

    const [alerts, counts, visibleCities] = await Promise.all([
      this.sos.findForAdmin({ ...query, cities }),
      this.sos.countByStatus(cities),
      this.visibleCities(caller),
    ]);

    return { alerts, counts, cities: visibleCities };
  }

  async findOne(caller: JwtPayload, id: Uuid): Promise<AdminSosAlert> {
    const alert = await this.sos.findOneForAdmin(id);
    if (!alert) throw DomainError.notFound('SOS alert', id);
    this.assertVisible(caller, alert);
    return alert;
  }

  async acknowledge(caller: JwtPayload, id: Uuid): Promise<AdminSosAlert> {
    const existing = await this.findOne(caller, id);

    const acknowledged = await this.sos.acknowledge(id, { adminId: caller.sub });

    this.logger.warn(
      {
        sosId: id,
        tripCode: existing.tripCode,
        raisedBy: existing.raisedByType,
        operator: caller.sub,
        secondsOpen: existing.secondsOpen,
      },
      'SOS alert acknowledged',
    );
    return acknowledged;
  }

  async resolve(caller: JwtPayload, id: Uuid, input: ResolveSosInput): Promise<AdminSosAlert> {
    const existing = await this.findOne(caller, id);

    const resolved = await this.sos.resolve(id, {
      adminId: caller.sub,
      resolutionNote: input.resolutionNote,
      falseAlarm: input.falseAlarm ?? false,
    });

    this.logger.warn(
      {
        sosId: id,
        tripCode: existing.tripCode,
        outcome: resolved.status,
        operator: caller.sub,
        secondsOpen: resolved.secondsOpen,
      },
      'SOS alert closed',
    );
    return resolved;
  }

  /**
   * An alert attached to a ride is scoped by that ride's city. One raised
   * outside a ride belongs to nobody's city and is visible to everybody —
   * see the note at the top of this class.
   */
  private assertVisible(caller: JwtPayload, alert: AdminSosAlert): void {
    if (alert.city === null) return;
    if (!adminCanSeeCity(caller.cityScope, alert.city)) {
      throw DomainError.forbidden(`Your account does not cover ${alert.city}.`);
    }
  }

  private resolveCities(caller: JwtPayload, requested?: string[]): string[] | undefined {
    const scope = caller.cityScope;
    if (!scope || scope.length === 0) return requested;
    if (!requested || requested.length === 0) return [...scope];

    const allowed = requested.filter((city) => adminCanSeeCity(scope, city));
    if (allowed.length === 0) {
      throw DomainError.forbidden(`Your account does not cover ${requested.join(', ')}.`);
    }
    return allowed;
  }

  private async visibleCities(caller: JwtPayload): Promise<string[]> {
    const scope = caller.cityScope;
    if (scope && scope.length > 0) return [...scope].sort();
    return this.admins.listCities();
  }
}
