import { Injectable } from '@nestjs/common';
import { GeoPoint, haversineKm, Uuid } from '@sawaari/shared';
import { IRouteEstimator, RouteEstimate } from './route-estimator.interface';

/** Straight line to road distance. Measured against Patna trips; revisit per city. */
const ROAD_FACTOR = 1.4;
/** Average city speed across Patna, Gaya and Muzaffarpur traffic. */
const AVERAGE_SPEED_KMPH = 20;

export { haversineKm };

/**
 * Geometric approximation, used when no routing provider is configured.
 *
 * It is deliberately a separate class rather than a fallback inside another
 * one: swapping in an OSRM implementation should be a change to one provider
 * binding, not an edit to a branch.
 */
@Injectable()
export class HaversineRouteEstimator implements IRouteEstimator {
  async estimate(from: GeoPoint, to: GeoPoint): Promise<RouteEstimate> {
    const distanceKm = Math.round(haversineKm(from, to) * ROAD_FACTOR * 10) / 10;
    return {
      distanceKm,
      durationMinutes: Math.max(1, Math.round((distanceKm / AVERAGE_SPEED_KMPH) * 60)),
    };
  }

  async pickupEtaMinutes(_pickup: GeoPoint, _vehicleTypeId: Uuid): Promise<number> {
    return 5;
  }
}
