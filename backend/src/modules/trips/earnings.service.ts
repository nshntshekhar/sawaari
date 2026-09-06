import { Inject, Injectable } from '@nestjs/common';
import {
  DriverDailyEarnings,
  EarningsPeriod,
  EarningsSummary,
  round2,
  Trip,
  Uuid,
} from '@sawaari/shared';
import { RATING_REPOSITORY, TRIP_REPOSITORY } from '../../common/constants/tokens';
import { IRatingRepository, ITripRepository } from '../../common/interfaces';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const istDayStart = (epochMs: number): number =>
  Math.floor((epochMs + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;

const istDateKey = (iso: string): string =>
  new Date(Date.parse(iso) + IST_OFFSET_MS).toISOString().slice(0, 10);

/**
 * The driver Earnings screen.
 *
 * It lives in the trips module rather than the drivers module because it is
 * computed entirely from completed trips — putting it in drivers/ would make
 * DriversModule and TripsModule import each other.
 *
 * The daily rollup matches the v_driver_daily_earnings view, with one addition
 * the view cannot make: tips, which sit in ratings.tip_amount, outside the fare
 * and outside the commission base.
 */
@Injectable()
export class EarningsService {
  constructor(
    @Inject(TRIP_REPOSITORY) private readonly trips: ITripRepository,
    @Inject(RATING_REPOSITORY) private readonly ratings: IRatingRepository,
  ) {}

  async summary(driverId: Uuid, period: EarningsPeriod): Promise<EarningsSummary> {
    const { fromMs, toMs } = this.window(period);

    const { items } = await this.trips.findMany({
      driverId,
      status: 'completed',
      fromDate: new Date(fromMs).toISOString(),
      toDate: new Date(toMs).toISOString(),
      page: 1,
      pageSize: 100,
    });

    const completed = items.filter((trip) => trip.completedAt !== null);
    const tripIds = new Set(completed.map((trip) => trip.id));

    const driverRatings = await this.ratings.listForDriver(driverId, 200);
    const tips = round2(
      driverRatings
        .filter((rating) => tripIds.has(rating.tripId))
        .reduce((total, rating) => total + rating.tipAmount, 0),
    );

    const grossFare = round2(this.sum(completed, (trip) => trip.totalFare));
    const commission = round2(this.sum(completed, (trip) => trip.commissionAmount));
    const netTripEarning = round2(this.sum(completed, (trip) => trip.driverEarning));
    const cashCollected = round2(
      this.sum(completed, (trip) => (trip.paymentMethod === 'cash' ? trip.totalFare : 0)),
    );
    const totalTakeHome = round2(netTripEarning + tips);

    return {
      driverId,
      period,
      fromDate: new Date(fromMs + IST_OFFSET_MS).toISOString().slice(0, 10),
      toDate: new Date(toMs + IST_OFFSET_MS).toISOString().slice(0, 10),
      tripsCount: completed.length,
      distanceKm: round2(this.sum(completed, (trip) => trip.distanceKm)),
      grossFare,
      commission,
      netTripEarning,
      tips,
      totalTakeHome,
      cashCollected,
      // Negative means the driver is holding more cash than they have earned
      // and owes the platform the difference.
      settlementDue: round2(totalTakeHome - cashCollected),
      daily: this.rollUpByDay(driverId, completed),
    };
  }

  private window(period: EarningsPeriod): { fromMs: number; toMs: number } {
    const todayStart = istDayStart(Date.now());
    const toMs = todayStart + DAY_MS - 1;

    if (period === 'today') return { fromMs: todayStart, toMs };
    if (period === 'week') return { fromMs: todayStart - 6 * DAY_MS, toMs };
    return { fromMs: todayStart - 29 * DAY_MS, toMs };
  }

  private rollUpByDay(driverId: Uuid, trips: Trip[]): DriverDailyEarnings[] {
    const byDay = new Map<string, DriverDailyEarnings>();

    for (const trip of trips) {
      const key = istDateKey(trip.completedAt as string);
      const day = byDay.get(key) ?? {
        driverId,
        earningDate: key,
        tripsCount: 0,
        distanceKm: 0,
        onlineMinutes: 0,
        grossFare: 0,
        commission: 0,
        netEarning: 0,
        cashCollected: 0,
      };

      day.tripsCount += 1;
      day.distanceKm = round2(day.distanceKm + trip.distanceKm);
      day.onlineMinutes += trip.durationMinutes;
      day.grossFare = round2(day.grossFare + trip.totalFare);
      day.commission = round2(day.commission + trip.commissionAmount);
      day.netEarning = round2(day.netEarning + trip.driverEarning);
      if (trip.paymentMethod === 'cash') {
        day.cashCollected = round2(day.cashCollected + trip.totalFare);
      }
      byDay.set(key, day);
    }

    return [...byDay.values()].sort((a, b) => a.earningDate.localeCompare(b.earningDate));
  }

  private sum(trips: Trip[], pick: (trip: Trip) => number): number {
    return trips.reduce((total, trip) => total + pick(trip), 0);
  }
}
