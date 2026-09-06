import axios, { type AxiosError, type AxiosInstance } from 'axios';
import type { ApiErrorResponse, ApiResponse, DomainErrorCode } from '@sawaari/shared';
import { env } from '../../config/env';
import { getSession, setSession } from '../session';

/**
 * An error the API answered with, in the shape the backend's exception filter
 * always produces. React Query surfaces this to the screen; nothing is
 * swallowed.
 */
export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly code?: DomainErrorCode | string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** True when the rider or driver can fix it by doing something different. */
  get isActionable(): boolean {
    return this.statusCode >= 400 && this.statusCode < 500;
  }

  static from(error: unknown): ApiError {
    if (error instanceof ApiError) return error;

    const axiosError = error as AxiosError<ApiErrorResponse>;
    if (axiosError?.isAxiosError) {
      if (!axiosError.response) {
        return new ApiError(
          0,
          'Could not reach Sawaari. Check your connection and try again.',
          'NETWORK',
        );
      }
      const body = axiosError.response.data;
      const message = Array.isArray(body?.message)
        ? (body.message[0] ?? 'Something went wrong')
        : (body?.message ?? axiosError.message);
      return new ApiError(axiosError.response.status, message, body?.code, body);
    }

    return new ApiError(0, error instanceof Error ? error.message : 'Something went wrong');
  }
}

/**
 * One axios instance for the whole app: bearer token in, envelope off, refresh
 * on a single 401.
 */
export function createApiClient(): AxiosInstance {
  const client = axios.create({
    baseURL: env.apiBaseUrl,
    timeout: env.apiTimeoutMs,
    headers: { 'Content-Type': 'application/json' },
  });

  client.interceptors.request.use((config) => {
    const session = getSession();
    if (session?.accessToken) {
      config.headers.Authorization = `Bearer ${session.accessToken}`;
    }
    return config;
  });

  let refreshing: Promise<string | null> | null = null;

  client.interceptors.response.use(
    (response) => response,
    async (error: AxiosError<ApiErrorResponse>) => {
      const original = error.config as (typeof error.config & { _retried?: boolean }) | undefined;
      const session = getSession();

      const canRetry =
        error.response?.status === 401 &&
        original &&
        !original._retried &&
        session?.refreshToken &&
        !original.url?.includes('/auth/');

      if (!canRetry) {
        throw ApiError.from(error);
      }

      original._retried = true;
      refreshing ??= client
        .post<ApiResponse<{ accessToken: string; refreshToken: string }>>('/auth/refresh', {
          refreshToken: session?.refreshToken,
        })
        .then((response) => {
          const tokens = response.data.data;
          const existing = getSession();
          if (existing) {
            setSession({
              ...existing,
              accessToken: tokens.accessToken,
              refreshToken: tokens.refreshToken,
            });
          }
          return tokens.accessToken;
        })
        .catch(() => {
          // The refresh token is gone too. Sign out so the UI can react.
          setSession(null);
          return null;
        })
        .finally(() => {
          refreshing = null;
        });

      const accessToken = await refreshing;
      if (!accessToken) throw ApiError.from(error);

      original.headers = original.headers ?? {};
      original.headers.Authorization = `Bearer ${accessToken}`;
      return client.request(original);
    },
  );

  return client;
}

/** Every endpoint answers { data, meta? }; this is the only place it is unwrapped. */
export const unwrap = <T>(payload: ApiResponse<T>): T => payload.data;
