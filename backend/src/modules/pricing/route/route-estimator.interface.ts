import { GeoPoint, Uuid } from '@sawaari/shared';

export const ROUTE_ESTIMATOR = 'IRouteEstimator' as const;

export interface RouteEstimate {
  distanceKm: number;
  durationMinutes: number;
}

/**
 * How far and how long between two points.
 *
 * This is a port, not a table: in production it is a routing provider (OSRM,
 * Google Directions, Mapbox). Until one is wired in, HaversineRouteEstimator
 * approximates it, and MockRouteEstimator answers from the seeded routes so
 * the demo matches the mockup exactly.
 */
export interface IRouteEstimator {
  estimate(from: GeoPoint, to: GeoPoint): Promise<RouteEstimate>;
  /** Minutes until the nearest driver of this type reaches the pickup. */
  pickupEtaMinutes(pickup: GeoPoint, vehicleTypeId: Uuid): Promise<number>;
}
