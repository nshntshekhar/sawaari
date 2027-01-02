import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
import type {
  AdminDriver,
  AdminDriverBoard,
  AdminDriverQuery,
  CreateDriverInput,
  UpdateDriverInput,
  Uuid,
  VehicleInput,
  VehicleType,
} from '@sawaari/shared';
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

// ---------------------------------------------------------------------------
// OPS-06: creating, editing and taking off the road
// ---------------------------------------------------------------------------

/**
 * Every write below invalidates the whole driver tree for the same reason
 * the verification decisions do: a change moves the row between filters and
 * shifts the counts, and a console showing a stale count after an action is
 * worse than one that takes an extra moment.
 */
function useDriverWrite<TArgs>(
  write: (args: TArgs) => Promise<AdminDriver>,
): UseMutationResult<AdminDriver, Error, TArgs> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: driverKeys.all });
    },
  });
}

export function useCreateDriver(): UseMutationResult<AdminDriver, Error, CreateDriverInput> {
  return useDriverWrite((input: CreateDriverInput) => services.drivers.create(input));
}

export function useUpdateDriver(): UseMutationResult<
  AdminDriver,
  Error,
  { id: Uuid; input: UpdateDriverInput }
> {
  return useDriverWrite(({ id, input }: { id: Uuid; input: UpdateDriverInput }) =>
    services.drivers.update(id, input),
  );
}

export function useSuspendDriver(): UseMutationResult<
  AdminDriver,
  Error,
  { id: Uuid; reason: string }
> {
  return useDriverWrite(({ id, reason }: { id: Uuid; reason: string }) =>
    services.drivers.suspend(id, reason),
  );
}

export function useReinstateDriver(): UseMutationResult<AdminDriver, Error, Uuid> {
  return useDriverWrite((id: Uuid) => services.drivers.reinstate(id));
}

export function useAddVehicle(): UseMutationResult<
  AdminDriver,
  Error,
  { id: Uuid; input: VehicleInput }
> {
  return useDriverWrite(({ id, input }: { id: Uuid; input: VehicleInput }) =>
    services.drivers.addVehicle(id, input),
  );
}

export function useUpdateVehicle(): UseMutationResult<
  AdminDriver,
  Error,
  { id: Uuid; vehicleId: Uuid; input: Partial<VehicleInput> }
> {
  return useDriverWrite(
    ({ id, vehicleId, input }: { id: Uuid; vehicleId: Uuid; input: Partial<VehicleInput> }) =>
      services.drivers.updateVehicle(id, vehicleId, input),
  );
}

export function useRetireVehicle(): UseMutationResult<
  AdminDriver,
  Error,
  { id: Uuid; vehicleId: Uuid }
> {
  return useDriverWrite(({ id, vehicleId }: { id: Uuid; vehicleId: Uuid }) =>
    services.drivers.retireVehicle(id, vehicleId),
  );
}

/**
 * The ride types, for the vehicle form's dropdown. They change about once a
 * year, so this is cached for the session rather than refetched per form.
 */
export function useVehicleTypes(): UseQueryResult<VehicleType[]> {
  return useQuery({
    queryKey: ['vehicle-types'],
    queryFn: () => services.drivers.vehicleTypes(),
    staleTime: Infinity,
  });
}
