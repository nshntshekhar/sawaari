import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GeoPoint, RideEstimate, SavedPlace, TripDetails, Uuid, VehicleType } from '@sawaari/shared';
import { pricingService, tripService, userService } from '../services';
import type { BookRideRequest } from '../services';
import { queryKeys } from './queryKeys';

/**
 * The rider's data.
 *
 * Screens import these hooks and nothing else. Whether the numbers came from a
 * JSON fixture or the API is settled inside the service layer; React Query's
 * loading and error states are the same either way.
 */

export function useVehicleTypes() {
  return useQuery<VehicleType[]>({
    queryKey: queryKeys.vehicleTypes,
    queryFn: () => pricingService.listVehicleTypes(),
    staleTime: 60 * 60 * 1000, // ride types change about never
  });
}

export function useSavedPlaces() {
  return useQuery<SavedPlace[]>({
    queryKey: queryKeys.savedPlaces,
    queryFn: () => userService.savedPlaces(),
    staleTime: 5 * 60 * 1000,
  });
}

export function useRideEstimate(params: {
  city: string;
  pickup: GeoPoint | null;
  drop: GeoPoint | null;
  promoCodeId?: Uuid | null;
}) {
  const { city, pickup, drop, promoCodeId } = params;
  return useQuery<RideEstimate>({
    queryKey: queryKeys.estimate(
      city,
      pickup ? `${pickup.longitude},${pickup.latitude}` : 'none',
      drop ? `${drop.longitude},${drop.latitude}` : 'none',
      promoCodeId,
    ),
    queryFn: () =>
      pricingService.estimateRide({
        city,
        pickupLocation: pickup as GeoPoint,
        dropLocation: drop as GeoPoint,
        promoCodeId,
      }),
    enabled: pickup !== null && drop !== null,
    staleTime: 60 * 1000,
  });
}

/**
 * The rider's live trip.
 *
 * Polled while a trip is in flight, because a driver accepting is something
 * that happens elsewhere. A websocket would replace the refetchInterval and
 * nothing else.
 */
export function useActiveTrip(options?: { poll?: boolean }) {
  return useQuery<TripDetails | null>({
    queryKey: queryKeys.activeTrip,
    queryFn: () => tripService.getActiveTrip(),
    refetchInterval: options?.poll === false ? false : 3000,
    staleTime: 0,
  });
}

export function useTrip(id: Uuid | null) {
  return useQuery<TripDetails>({
    queryKey: queryKeys.trip(id ?? 'none'),
    queryFn: () => tripService.getTrip(id as Uuid),
    enabled: id !== null,
  });
}

export function useTripHistory(page = 1, pageSize = 20) {
  return useQuery({
    queryKey: queryKeys.tripHistory({ page, pageSize }),
    queryFn: () => tripService.getHistory({ page, pageSize }),
  });
}

export function useBookRide() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: BookRideRequest) => tripService.bookRide(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.activeTrip }),
  });
}

export function useCancelTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, reason }: { tripId: Uuid; reason?: string }) =>
      tripService.cancelTrip(tripId, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.activeTrip });
      void queryClient.invalidateQueries({ queryKey: queryKeys.driverActiveTrip });
    },
  });
}
