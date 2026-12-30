import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
import type { AdminDriver, AdminDriverBoard, AdminDriverQuery, Uuid } from '@sawaari/shared';
import { services } from '../services';

export const driverKeys = {
  all: ['drivers'] as const,
  board: (query: AdminDriverQuery) => ['drivers', 'board', query] as const,
  detail: (id: Uuid) => ['drivers', 'detail', id] as const,
};

export function useDriverBoard(query: AdminDriverQuery): UseQueryResult<AdminDriverBoard> {
  return useQuery({
    queryKey: driverKeys.board(query),
    queryFn: () => services.drivers.board(query),
    placeholderData: (previous) => previous,
  });
}

export function useDriver(id: Uuid | undefined): UseQueryResult<AdminDriver> {
  return useQuery({
    queryKey: driverKeys.detail(id ?? 'none'),
    queryFn: () => services.drivers.findOne(id as Uuid),
    enabled: Boolean(id),
  });
}

/**
 * Approve or reject.
 *
 * Both invalidate the whole driver tree rather than patching the cache by
 * hand: a decision changes the row, the counts and which filter the driver
 * belongs under, and an ops console that shows a stale count after an action
 * is worse than one that takes an extra moment.
 */
export function useVerifyDriver(): UseMutationResult<AdminDriver, Error, Uuid> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: Uuid) => services.drivers.verify(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: driverKeys.all });
    },
  });
}

export function useRejectDriver(): UseMutationResult<
  AdminDriver,
  Error,
  { id: Uuid; reason: string }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }) => services.drivers.reject(id, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: driverKeys.all });
    },
  });
}
