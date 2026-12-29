import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { AdminPermission, AdminUser } from '@sawaari/shared';
import { services } from '../services';
import { readSession } from '../services/session-store';

/**
 * Who is signed in, for the whole console.
 *
 * Deliberately not React Query: the session is not server state that a screen
 * happens to want, it is the precondition for every screen. Keeping it in a
 * context means the router can ask "signed in yet?" synchronously instead of
 * flashing a login form at someone who already is.
 */

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

interface SessionValue {
  status: SessionStatus;
  admin: AdminUser | null;
  permissions: readonly AdminPermission[];
  can: (permission: AdminPermission) => boolean;
  /** Every permission in the list. Use for screens that both read and write. */
  canAll: (...permissions: AdminPermission[]) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }): JSX.Element {
  const [status, setStatus] = useState<SessionStatus>(() =>
    readSession() ? 'loading' : 'anonymous',
  );
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [permissions, setPermissions] = useState<readonly AdminPermission[]>([]);

  // A stored token only means we had one; it may be expired or the account
  // may have been suspended. Ask the server before trusting it.
  useEffect(() => {
    if (status !== 'loading') return;
    let cancelled = false;

    void services.auth
      .me()
      .then((profile) => {
        if (cancelled) return;
        setAdmin(profile.admin);
        setPermissions(profile.permissions);
        setStatus('authenticated');
      })
      .catch(() => {
        if (cancelled) return;
        setAdmin(null);
        setPermissions([]);
        setStatus('anonymous');
      });

    return () => {
      cancelled = true;
    };
  }, [status]);

  const login = useCallback(async (email: string, password: string) => {
    const session = await services.auth.login(email, password);
    setAdmin(session.admin);
    setPermissions(session.permissions);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    await services.auth.logout();
    setAdmin(null);
    setPermissions([]);
    setStatus('anonymous');
  }, []);

  const value = useMemo<SessionValue>(
    () => ({
      status,
      admin,
      permissions,
      can: (permission) => permissions.includes(permission),
      canAll: (...required) => required.every((permission) => permissions.includes(permission)),
      login,
      logout,
    }),
    [status, admin, permissions, login, logout],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
