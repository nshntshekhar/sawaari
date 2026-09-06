import type { DomainErrorCode } from '@sawaari/shared';
import { ApiError } from '../api/client';

/**
 * The mock services fail the way the API fails — same status, same machine
 * code — so a screen's error handling is exercised identically in both modes.
 */
export const mockError = (
  statusCode: number,
  code: DomainErrorCode,
  message: string,
): ApiError => new ApiError(statusCode, message, code);

export const notFound = (entity: string): ApiError =>
  mockError(404, 'SAWAARI_NOT_FOUND', `${entity} was not found`);

export const forbidden = (message: string): ApiError =>
  mockError(403, 'SAWAARI_FORBIDDEN', message);
