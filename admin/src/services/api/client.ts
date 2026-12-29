import type { AdminSession, ApiErrorResponse, ApiResponse } from '@sawaari/shared';
import { env } from '../../config/env';
import { ServiceError } from '../types';
import { clearSession, isExpiring, readSession, writeSession } from '../session-store';

/**
 * The one place the console talks to the network.
 *
 * Unwraps the API's { data, meta? } envelope, turns its
 * { statusCode, message, error, code } body into a ServiceError, and refreshes
 * an expiring access token once before giving up. Nothing above this file
 * knows about HTTP.
 */

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Query parameters; undefined and empty values are dropped. */
  params?: Record<string, string | number | boolean | string[] | undefined>;
  /** Login and refresh are the two calls that must not try to refresh. */
  anonymous?: boolean;
  signal?: AbortSignal;
}

/** Only one refresh in flight, however many requests notice at once. */
let refreshInFlight: Promise<string | null> | null = null;

function buildUrl(path: string, params?: RequestOptions['params']): string {
  const url = new URL(`${env.apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      url.searchParams.set(key, value.join(','));
    } else {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

async function toServiceError(response: Response): Promise<ServiceError> {
  let message = response.statusText || 'The request failed.';
  let code: string | undefined;
  try {
    const body = (await response.json()) as Partial<ApiErrorResponse>;
    if (body?.message) {
      message = Array.isArray(body.message) ? body.message.join('; ') : body.message;
    }
    code = body?.code;
  } catch {
    // A non-JSON body (a proxy error page, say). Keep the status text.
  }
  return new ServiceError(response.status, message, code);
}

async function refreshAccessToken(): Promise<string | null> {
  const stored = readSession();
  if (!stored?.refreshToken) return null;

  refreshInFlight ??= (async () => {
    try {
      const response = await fetch(buildUrl('/admin/auth/refresh'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: stored.refreshToken }),
      });
      if (!response.ok) {
        clearSession();
        return null;
      }
      const envelope = (await response.json()) as ApiResponse<AdminSession>;
      return writeSession(envelope.data).accessToken;
    } catch {
      clearSession();
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, params, anonymous = false, signal } = options;

  let token: string | null = null;
  if (!anonymous) {
    const stored = readSession();
    token = stored?.accessToken ?? null;
    if (stored && isExpiring(stored)) {
      token = (await refreshAccessToken()) ?? token;
    }
  }

  const send = async (bearer: string | null): Promise<Response> =>
    fetch(buildUrl(path, params), {
      method,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal ? { signal } : {}),
    });

  let response = await send(token);

  // A 401 on a token we believed was good: refresh once, then retry once.
  if (response.status === 401 && !anonymous && token) {
    const fresh = await refreshAccessToken();
    if (fresh) response = await send(fresh);
  }

  if (!response.ok) {
    const error = await toServiceError(response);
    if (error.isAuthFailure) clearSession();
    throw error;
  }

  if (response.status === 204) return undefined as T;

  const envelope = (await response.json()) as ApiResponse<T>;
  return envelope.data;
}
