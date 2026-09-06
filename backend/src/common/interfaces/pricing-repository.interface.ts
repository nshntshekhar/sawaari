import {
  CommissionSetting,
  FareRule,
  IsoDateTime,
  PromoCode,
  SurgeRule,
  Uuid,
} from '@sawaari/shared';

/**
 * Reads the pricing configuration. The arithmetic itself lives in
 * PricingService, which mirrors fn_calculate_fare and fn_trip_commission.
 */
export interface IPricingRepository {
  findFareRule(city: string, vehicleTypeId: Uuid, at?: IsoDateTime): Promise<FareRule | null>;
  listFareRules(city: string, at?: IsoDateTime): Promise<FareRule[]>;
  /** Most specific active scope wins: city+type > city > type > global. */
  findCommissionSetting(
    city: string,
    vehicleTypeId: Uuid,
    at?: IsoDateTime,
  ): Promise<CommissionSetting | null>;
  findActiveSurge(city: string, vehicleTypeId: Uuid, at?: IsoDateTime): Promise<SurgeRule | null>;
  findPromoByCode(code: string): Promise<PromoCode | null>;
  findPromoById(id: Uuid): Promise<PromoCode | null>;
}
