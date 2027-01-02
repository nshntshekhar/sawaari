import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { AdminSosAlert, AdminSosBoard, AdminSosQuery, ResolveSosInput, Uuid } from '@sawaari/shared';
import { services } from '../services';
import { env } from '../config/env';

export const sosKeys = {
  all: ['sos'] as const,
  board: (query: AdminSosQuery) => ['sos', 'board', query] as const,
};

/**
 * The inbox, polled.
 *
 * On the same interval as the live board, and for a stronger reason: an alert
 * that arrives while nobody is looking at the tab is the whole failure mode
 * this screen exists to prevent. Refetching pauses when the tab is hidden —
 * that is a tradeoff worth naming, and the reason RT-01 (a socket gateway)
 * matters more for this screen than for any other.
 */
export function useSosBoard(query: AdminSosQuery = {}): UseQueryResult<AdminSosBoard> {
  return useQuery({
    queryKey: sosKeys.board(query),
    queryFn: () => services.sos.board(query),
    refetchInterval: env.liveRefreshMs,
    refetchIntervalInBackground: false,
    placeholderData: (previous) => previous,
  });
}

export function useAcknowledgeSos() {
  const queryClient = useQueryClient();
  return useMutation<AdminSosAlert, unknown, Uuid>({
    mutationFn: (id) => services.sos.acknowledge(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: sosKeys.all });
    },
  });
}

export function useResolveSos() {
  const queryClient = useQueryClient();
  return useMutation<AdminSosAlert, unknown, { id: Uuid; input: ResolveSosInput }>({
    mutationFn: ({ id, input }) => services.sos.resolve(id, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: sosKeys.all });
    },
  });
}
