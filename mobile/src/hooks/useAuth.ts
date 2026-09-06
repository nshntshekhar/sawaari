import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { RequestOtpResult } from '@sawaari/shared';
import { authService, type Session, getSession, subscribeToSession } from '../services';

/** The current session, kept in sync with the service layer's store. */
export function useSession(): Session | null {
  const [session, setSessionState] = useState<Session | null>(getSession);
  useEffect(() => subscribeToSession(setSessionState), []);
  return session;
}

export function useRequestOtp() {
  return useMutation<RequestOtpResult, Error, { phone: string }>({
    mutationFn: ({ phone }) => authService.requestOtp({ phone }),
  });
}

export function useVerifyOtp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ phone, otp }: { phone: string; otp: string }) =>
      authService.verifyOtp({ phone, otp }),
    // A new person is signed in; nothing cached under the old one is valid.
    onSuccess: () => queryClient.clear(),
  });
}

export function useSignOut(): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await authService.signOut();
    queryClient.clear();
  }, [queryClient]);
}
