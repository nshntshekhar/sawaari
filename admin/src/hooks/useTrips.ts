import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type {
  AdminLiveBoard,
  AdminTrip,
  AdminTripOffer,
  AdminTripQuery,
  Paginated,
  TripLocation,
  TripStatusHistoryEntry,
  Uuid,
} from '@sawaari/shared';
import { services } from '../services';
import { env } from '../config/env';

/**
 * The only way a screen gets trip data.
 *
 * No screen imports `services` directly: it calls one of these hooks, which
 * means swapping mock for live is invisible above this file, and caching,
 * refetching and error shape are decided once.
 */

export const tripKeys = {
  all: ['trips'] as const,
  live: (city?: string) => ['trips', 'live', city ?? 'all'] as const,
  list: (query: AdminTripQuery) => ['trips', 'list', query] as const,
  detail: (id: Uuid) => ['trips', 'detail', id] as const,
  history: (id: Uuid) => ['trips', 'history', id] as const,
  locations: (id: Uuid) => ['trips', 'locations', id] as const,
  offers: (id: Uuid) => ['trips', 'offers', id] as const,
};

/**
 * Polls, because the WebSocket gateway does not exist yet (RT-01). The
 * interval is configurable so it can be slowed down on a slow connection, and
 * refetching pauses when the tab is hidden so a console left open overnight
 * does not hammer the API.
 */
export function useLiveTrips(city?: string): UseQueryResult<AdminLiveBoard> {
  return useQuery({
    queryKey: tripKeys.live(city),
    queryFn: () => services.trips.liveBoard(city),
    refetchInterval: env.liveRefreshMs,
    refetchIntervalInBackground: false,
    // Keep the previous board on screen while the next one loads, so the
    // table does not blank out every ten seconds.
    placeholderData: (previous) => previous,
  });
}

export function useTripSearch(
  query: AdminTripQuery,
  options?: { enabled?: boolean },
): UseQueryResult<Paginated<AdminTrip>> {
  return useQuery({
    queryKey: tripKeys.list(query),
    queryFn: () => services.trips.list(query),
    enabled: options?.enabled ?? true,
    placeholderData: (previous) => previous,
  });
}

export function useTrip(id: Uuid | undefined): UseQueryResult<AdminTrip> {
  return useQuery({
    queryKey: tripKeys.detail(id ?? 'none'),
    queryFn: () => services.trips.findOne(id as Uuid),
    enabled: Boolean(id),
  });
}

export function useTripHistory(id: Uuid | undefined): UseQueryResult<TripStatusHistoryEntry[]> {
  return useQuery({
    queryKey: tripKeys.history(id ?? 'none'),
    queryFn: () => services.trips.history(id as Uuid),
    enabled: Boolean(id),
  });
}

/**
 * The GPS trail. Refetched on an interval only while the trip is still moving:
 * a finished trip's trail cannot change, and polling it would be pure noise.
 */
export function useTripLocations(
  id: Uuid | undefined,
  options?: { live?: boolean },
): UseQueryResult<TripLocation[]> {
  return useQuery({
    queryKey: tripKeys.locations(id ?? 'none'),
    queryFn: () => services.trips.locations(id as Uuid),
    enabled: Boolean(id),
    refetchInterval: options?.live ? env.liveRefreshMs : false,
    refetchIntervalInBackground: false,
  });
}

/** Who was offered this ride. Also only worth polling while it is still waiting. */
export function useTripOffers(
  id: Uuid | undefined,
  options?: { live?: boolean },
): UseQueryResult<AdminTripOffer[]> {
  return useQuery({
    queryKey: tripKeys.offers(id ?? 'none'),
    queryFn: () => services.trips.offers(id as Uuid),
    enabled: Boolean(id),
    refetchInterval: options?.live ? env.liveRefreshMs : false,
    refetchIntervalInBackground: false,
  });
}
