import type { ReactNode } from 'react';
import { ServiceError } from '../services';

export function LoadingState({ label = 'Loading' }: { label?: string }): JSX.Element {
  return (
    <div className="state" role="status" aria-live="polite">
      <span className="spinner" />
      <span>{label}…</span>
    </div>
  );
}

export function EmptyState({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}): JSX.Element {
  return (
    <div className="state">
      <p className="state__title">{title}</p>
      {detail ? <p>{detail}</p> : null}
      {action}
    </div>
  );
}

/**
 * One place that turns a thrown error into something an operator can act on.
 *
 * A console that says "something went wrong" at 11pm when a driver is stuck
 * is useless, so this distinguishes the three cases that need different
 * responses: your session went stale, you are not allowed, or the API is
 * unreachable.
 */
export function ErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}): JSX.Element {
  const { title, detail } = describe(error);
  return (
    <div className="state state--error" role="alert">
      <p className="state__title">{title}</p>
      <p>{detail}</p>
      {onRetry ? (
        <button type="button" className="button button--secondary" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function describe(error: unknown): { title: string; detail: string } {
  if (error instanceof ServiceError) {
    if (error.isAuthFailure) {
      return { title: 'Your session has expired', detail: 'Sign in again to carry on.' };
    }
    if (error.isForbidden) {
      return { title: 'Not allowed', detail: error.message };
    }
    if (error.status >= 500) {
      return { title: 'The API returned an error', detail: error.message };
    }
    return { title: 'That request was refused', detail: error.message };
  }
  if (error instanceof TypeError) {
    // fetch() rejects with a TypeError when it never reached the server.
    return {
      title: 'Cannot reach the API',
      detail: 'Check that the backend is running and that this origin is in its CORS_ORIGINS.',
    };
  }
  return {
    title: 'Something went wrong',
    detail: error instanceof Error ? error.message : String(error),
  };
}
