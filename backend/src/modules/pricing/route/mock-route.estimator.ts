import { Injectable } from '@nestjs/common';
import { DEMO_IDS, GeoPoint, Uuid } from '@sawaari/shared';
import { fixtureStore } from '../../../fixtures';
import { haversineKm, HaversineRouteEstimator } from './haversine-route.estimator';
import { IRouteEstimator, RouteEstimate } from './route-estimator.interface';

/** Two points are "the same place" within this many metres. */
const SAME_PLACE_METRES = 150;

/** Pickup ETAs by vehicle type, as shown on the rider Home screen. */
const ETA_BY_TYPE: Record<string, number> = {
  [DEMO_IDS.vehicleType.bike]: 2,
  [DEMO_IDS.vehicleType.auto]: 4,
  [DEMO_IDS.vehicleType.cabMini]: 6,
  [DEMO_IDS.vehicleType.cabSedan]: 8,
  [DEMO_IDS.vehicleType.suv]: 11,
};

/**
 * Answers from the routes already in the seed, so Gandhi Maidan -> Patna
 * Junction is 3.0 km / 12 min here exactly as it is in the database — and
 * therefore ₹90 for an Auto, exactly as in the mockup. Anything not seeded
 * falls through to the geometric estimate.
 */
@Injectable()
export class MockRouteEstimator implements IRouteEstimator {
  private readonly fallback = new HaversineRouteEstimator();

  async estimate(from: GeoPoint, to: GeoPoint): Promise<RouteEstimate> {
    const seeded = fixtureStore().trips.find(
      (trip) =>
        this.isSamePlace(trip.pickupLocation, from) &&
        this.isSamePlace(trip.dropLocation, to) &&
        trip.distanceKm > 0,
    );

    if (seeded) {
      return { distanceKm: seeded.distanceKm, durationMinutes: seeded.durationMinutes };
    }
    return this.fallback.estimate(from, to);
  }

  async pickupEtaMinutes(pickup: GeoPoint, vehicleTypeId: Uuid): Promise<number> {
    const nearest = fixtureStore()
      .drivers.filter((driver) => driver.availability === 'online' && driver.currentLocation)
      .map((driver) => haversineKm(driver.currentLocation as GeoPoint, pickup))
      .sort((a, b) => a - b)[0];

    if (nearest !== undefined) {
      // 20 km/h plus a minute for the driver to set off.
      return Math.max(1, Math.round((nearest / 20) * 60) + 1);
    }
    return ETA_BY_TYPE[vehicleTypeId] ?? 5;
  }

  private isSamePlace(a: GeoPoint | null, b: GeoPoint): boolean {
    return a !== null && haversineKm(a, b) * 1000 <= SAME_PLACE_METRES;
  }
}
