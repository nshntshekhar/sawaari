import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SubmitRatingInput, Uuid } from '@sawaari/shared';
import { ratingService } from '../services';
import { queryKeys } from './queryKeys';

export function useSubmitRating() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      tripId,
      ...input
    }: Omit<SubmitRatingInput, 'role' | 'raterUserId'>) => ratingService.submit(tripId, input),
    onSuccess: (_rating, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.trip(variables.tripId as Uuid) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activeTrip });
    },
  });
}
