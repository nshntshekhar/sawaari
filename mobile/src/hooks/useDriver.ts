import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Driver,
  DriverAvailability,
  EarningsPeriod,
  EarningsSummary,
  TripDetails,
  Uuid,
} from '@sawaari/shared';
import { driverService, tripService } from '../services';
import type { CompleteTripRequest } from '../services';
import { queryKeys } from './queryKeys';

/** The driver's own row: rating, availability, totals. */
export function useDriverMe() {
  return useQuery<Driver>({
    queryKey: queryKeys.driverMe,
    queryFn: () => driverService.me(),
  });
}

export function useDriverProfile(driverId: Uuid | null) {
  return useQuery({
    queryKey: queryKeys.driverProfile(driverId ?? 'none'),
    queryFn: () => driverService.getProfile(driverId as Uuid),
    enabled: driverId !== null,
  });
}

export function useSetAvailability() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (availability: Extract<DriverAvailability, 'online' | 'offline'>) =>
      driverService.setAvailability(availability),
    onSuccess: (driver) => {
      queryClient.setQueryData(queryKeys.driverMe, driver);
    },
  });
}

/** The driver's live trip. Polled for the same reason the rider's is. */
export function useDriverActiveTrip(options?: { poll?: boolean }) {
  return useQuery<TripDetails | null>({
    queryKey: queryKeys.driverActiveTrip,
    queryFn: () => tripService.getDriverActiveTrip(),
    refetchInterval: options?.poll === false ? false : 3000,
    staleTime: 0,
  });
}

export function useEarnings(period: EarningsPeriod) {
  return useQuery<EarningsSummary>({
    queryKey: queryKeys.earnings(period),
    queryFn: () => driverService.getEarnings(period),
    staleTime: 30 * 1000,
  });
}

/**
 * The four moves a driver makes on a trip. Each invalidates the active trip so
 * the screen re-renders from the server's version, never from an optimistic
 * guess — the status rules live in the database and the client does not get to
 * assume they passed.
 */
function useTripAction<TInput>(action: (input: TInput) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.driverActiveTrip });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activeTrip });
    },
  });
}

export const useAcceptTrip = () =>
  useTripAction(({ tripId, vehicleId }: { tripId: Uuid; vehicleId: Uuid }) =>
    tripService.acceptTrip(tripId, vehicleId),
  );

export const useMarkArrived = () =>
  useTripAction(({ tripId }: { tripId: Uuid }) => tripService.markArrived(tripId));

export const useStartTrip = () =>
  useTripAction(({ tripId, otp }: { tripId: Uuid; otp: string }) =>
    tripService.startTrip(tripId, otp),
  );

export function useCompleteTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, ...input }: CompleteTripRequest & { tripId: Uuid }) =>
      tripService.completeTrip(tripId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.driverActiveTrip });
      void queryClient.invalidateQueries({ queryKey: ['drivers', 'me', 'earnings'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.driverMe });
    },
  });
}
