import type { IsoDate, Money, Uuid } from './common';

/** One row of the v_driver_daily_earnings view. */
export interface DriverDailyEarnings {
  driverId: Uuid;
  earningDate: IsoDate;
  tripsCount: number;
  distanceKm: number;
  onlineMinutes: number;
  grossFare: Money;
  commission: Money;
  netEarning: Money;
  cashCollected: Money;
}

export type EarningsPeriod = 'today' | 'week' | 'month';

/** What the driver Earnings screen renders. */
export interface EarningsSummary {
  driverId: Uuid;
  period: EarningsPeriod;
  fromDate: IsoDate;
  toDate: IsoDate;
  tripsCount: number;
  distanceKm: number;
  grossFare: Money;
  commission: Money;
  /** grossFare - commission. Tips are separate and commission-free. */
  netTripEarning: Money;
  tips: Money;
  /** netTripEarning + tips. */
  totalTakeHome: Money;
  cashCollected: Money;
  /** totalTakeHome - cashCollected. Negative means the driver owes the float. */
  settlementDue: Money;
  daily: DriverDailyEarnings[];
}
