import { Injectable } from '@nestjs/common';
import {
  CommissionSetting,
  FareRule,
  IsoDateTime,
  PromoCode,
  SurgeRule,
  Uuid,
} from '@sawaari/shared';
import { IPricingRepository } from '../../../common/interfaces';
import { fixtureStore } from '../../../fixtures';

const IST_OFFSET_MINUTES = 5 * 60 + 30;

const withinWindow = (from: IsoDateTime, to: IsoDateTime | null, at: number): boolean =>
  Date.parse(from) <= at && (to === null || Date.parse(to) > at);

@Injectable()
export class MockPricingRepository implements IPricingRepository {
  private get store() {
    return fixtureStore();
  }

  async findFareRule(city: string, vehicleTypeId: Uuid, at?: IsoDateTime): Promise<FareRule | null> {
    const moment = at ? Date.parse(at) : Date.now();
    return (
      this.store.fareRules
        .filter(
          (rule) =>
            rule.city.toLowerCase() === city.toLowerCase() &&
            rule.vehicleTypeId === vehicleTypeId &&
            rule.isActive &&
            withinWindow(rule.effectiveFrom, rule.effectiveTo, moment),
        )
        .sort((a, b) => Date.parse(b.effectiveFrom) - Date.parse(a.effectiveFrom))[0] ?? null
    );
  }

  async listFareRules(city: string, at?: IsoDateTime): Promise<FareRule[]> {
    const moment = at ? Date.parse(at) : Date.now();
    return this.store.fareRules.filter(
      (rule) =>
        rule.city.toLowerCase() === city.toLowerCase() &&
        rule.isActive &&
        withinWindow(rule.effectiveFrom, rule.effectiveTo, moment),
    );
  }

  /** Most specific active scope wins: city+type > city > type > global. */
  async findCommissionSetting(
    city: string,
    vehicleTypeId: Uuid,
    at?: IsoDateTime,
  ): Promise<CommissionSetting | null> {
    const moment = at ? Date.parse(at) : Date.now();
    const candidates = this.store.commissionSettings.filter(
      (setting) =>
        setting.isActive &&
        withinWindow(setting.effectiveFrom, setting.effectiveTo, moment) &&
        (setting.city === null || setting.city.toLowerCase() === city.toLowerCase()) &&
        (setting.vehicleTypeId === null || setting.vehicleTypeId === vehicleTypeId),
    );

    const specificity = (setting: CommissionSetting): number =>
      (setting.city !== null ? 2 : 0) + (setting.vehicleTypeId !== null ? 1 : 0);

    return (
      candidates.sort(
        (a, b) =>
          specificity(b) - specificity(a) || Date.parse(b.effectiveFrom) - Date.parse(a.effectiveFrom),
      )[0] ?? null
    );
  }

  async findActiveSurge(
    city: string,
    vehicleTypeId: Uuid,
    at?: IsoDateTime,
  ): Promise<SurgeRule | null> {
    const moment = at ? Date.parse(at) : Date.now();
    const localMinutes = (((moment / 60000 + IST_OFFSET_MINUTES) % 1440) + 1440) % 1440;
    const localDay = new Date(moment + IST_OFFSET_MINUTES * 60000).getUTCDay();

    const matches = this.store.surgeRules.filter((rule) => {
      if (!rule.isActive) return false;
      if (rule.city.toLowerCase() !== city.toLowerCase()) return false;
      if (rule.vehicleTypeId !== null && rule.vehicleTypeId !== vehicleTypeId) return false;
      if (rule.dayOfWeek !== null && rule.dayOfWeek !== localDay) return false;
      if (rule.startsAt && Date.parse(rule.startsAt) > moment) return false;
      if (rule.endsAt && Date.parse(rule.endsAt) <= moment) return false;
      if (!rule.startTime || !rule.endTime) return true;

      const start = this.toMinutes(rule.startTime);
      const end = this.toMinutes(rule.endTime);
      return start <= end
        ? localMinutes >= start && localMinutes < end
        : localMinutes >= start || localMinutes < end;
    });

    // Most specific first, then the strongest multiplier.
    return (
      matches.sort(
        (a, b) =>
          Number(b.vehicleTypeId !== null) - Number(a.vehicleTypeId !== null) ||
          b.multiplier - a.multiplier,
      )[0] ?? null
    );
  }

  async findPromoByCode(code: string): Promise<PromoCode | null> {
    return (
      this.store.promoCodes.find((promo) => promo.code.toLowerCase() === code.toLowerCase()) ?? null
    );
  }

  async findPromoById(id: Uuid): Promise<PromoCode | null> {
    return this.store.promoCodes.find((promo) => promo.id === id) ?? null;
  }

  private toMinutes(hhmm: string): number {
    const [hours = '0', mins = '0'] = hhmm.split(':');
    return Number.parseInt(hours, 10) * 60 + Number.parseInt(mins, 10);
  }
}
