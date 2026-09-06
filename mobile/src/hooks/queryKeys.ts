import type { EarningsPeriod, TripQuery, Uuid } from '@sawaari/shared';

/**
 * Every cache key in one place, so an invalidation after a mutation cannot
 * miss a screen that is showing the same data.
 */
export const queryKeys = {
  session: ['session'] as const,
  me: ['users', 'me'] as const,
  savedPlaces: ['users', 'me', 'saved-places'] as const,
  vehicleTypes: ['vehicle-types'] as const,
  estimate: (city: string, from: string, to: string, promoId?: string | null) =>
    ['pricing', 'estimate', city, from, to, promoId ?? 'none'] as const,
  activeTrip: ['trips', 'active'] as const,
  driverActiveTrip: ['driver', 'trips', 'active'] as const,
  trip: (id: Uuid) => ['trips', id] as const,
  tripHistory: (query?: TripQuery) => ['trips', 'history', query ?? {}] as const,
  tripStatusHistory: (id: Uuid) => ['trips', id, 'status-history'] as const,
  driverMe: ['drivers', 'me'] as const,
  driverProfile: (id: Uuid) => ['drivers', id, 'profile'] as const,
  earnings: (period: EarningsPeriod) => ['drivers', 'me', 'earnings', period] as const,
  wallet: ['wallet'] as const,
  walletTransactions: (page: number) => ['wallet', 'transactions', page] as const,
} as const;
