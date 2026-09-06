import type { AuthSession, JwtPayload } from '@sawaari/shared';

/**
 * Who is signed in, for the lifetime of the process.
 *
 * Deliberately in memory only. Persisting a refresh token belongs in
 * expo-secure-store, which is a dependency decision, not a detail — see the
 * open questions in the README. Everything else is already wired so that
 * swapping this module's storage is a change in one file.
 */
export interface Session {
  accessToken: string;
  refreshToken: string;
  userId: string;
  driverId: string | null;
  role: JwtPayload['role'];
  fullName: string;
  phone: string;
}

let current: Session | null = null;
const listeners = new Set<(session: Session | null) => void>();

export const getSession = (): Session | null => current;

export const requireSession = (): Session => {
  if (!current) throw new Error('Not signed in');
  return current;
};

export function setSession(session: Session | null): void {
  current = session;
  listeners.forEach((listener) => listener(current));
}

export function sessionFromAuth(auth: AuthSession): Session {
  return {
    accessToken: auth.accessToken,
    refreshToken: auth.refreshToken,
    userId: auth.user.id,
    driverId: auth.driver?.id ?? null,
    role: auth.role,
    fullName: auth.user.fullName,
    phone: auth.user.phone,
  };
}

export function subscribeToSession(listener: (session: Session | null) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
