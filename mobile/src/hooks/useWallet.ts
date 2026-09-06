import { useQuery } from '@tanstack/react-query';
import type { Wallet } from '@sawaari/shared';
import { walletService } from '../services';
import { queryKeys } from './queryKeys';

export function useWallet() {
  return useQuery<Wallet>({
    queryKey: queryKeys.wallet,
    queryFn: () => walletService.getWallet(),
    staleTime: 30 * 1000,
  });
}

export function useWalletTransactions(page = 1) {
  return useQuery({
    queryKey: queryKeys.walletTransactions(page),
    queryFn: () => walletService.getTransactions(page),
  });
}
