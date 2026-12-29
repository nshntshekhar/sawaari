import type { AdminSession } from '@sawaari/shared';

const STORAGE_KEY = 'sawaari.admin.session';

/**
 * Where the console keeps its tokens between page loads.
 *
 * localStorage is readable by any script on this origin, so it is only
 * defensible because the console will be served from its own origin behind an
 * allowlist (OPS-17) and carries no third-party script. The moment either of
 * those stops being true this should become an httpOnly cookie, which is a
 * backend change — hence the single module, so there is one place to change.
 */

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

let cached: StoredSession | null | undefined;

export function readSession(): StoredSession | null {
  if (cached !== undefined) return cached;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    cached = raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    // Private browsing, a disabled storage API, or corrupted JSON. Treat all
    // three as "not signed in" rather than breaking the whole console.
    cached = null;
  }
  return cached;
}

export function writeSession(session: AdminSession): StoredSession {
  const stored: StoredSession = {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresAt: Date.now() + session.expiresIn * 1000,
  };
  cached = stored;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Keep the in-memory copy; this tab still works until it is reloaded.
  }
  return stored;
}

export function clearSession(): void {
  cached = null;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do — the in-memory copy is already gone.
  }
}

/** True within a minute of expiry, so a refresh happens before a 401 does. */
export function isExpiring(session: StoredSession, skewMs = 60_000): boolean {
  return session.expiresAt - skewMs <= Date.now();
}
