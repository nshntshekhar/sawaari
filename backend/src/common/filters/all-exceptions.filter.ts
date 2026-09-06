import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiErrorResponse } from '@sawaari/shared';
import { DomainError } from '../errors/domain.error';

/**
 * The single place an error becomes a response body.
 *
 * Every failure — domain rule, validation, unhandled throw — leaves the API as
 * { statusCode, message, error, timestamp, path, code? }, so the mobile client
 * has exactly one error shape to parse.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const { status, message, error, code } = this.describe(exception);

    const body: ApiErrorResponse = {
      statusCode: status,
      message,
      error,
      timestamp: new Date().toISOString(),
      path: request.originalUrl ?? request.url,
      ...(code ? { code } : {}),
    };

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        { path: body.path, err: exception },
        `Unhandled error on ${request.method} ${body.path}`,
      );
    } else {
      this.logger.warn({ path: body.path, statusCode: status, code }, String(message));
    }

    response.status(status).json(body);
  }

  private describe(exception: unknown): {
    status: number;
    message: string | string[];
    error: string;
    code?: string;
  } {
    if (exception instanceof DomainError) {
      return {
        status: exception.status,
        message: exception.message,
        error: this.reasonPhrase(exception.status),
        code: exception.code,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();

      if (typeof payload === 'string') {
        return { status, message: payload, error: this.reasonPhrase(status) };
      }

      const record = payload as { message?: string | string[]; error?: string; code?: string };
      return {
        status,
        message: record.message ?? exception.message,
        error: record.error ?? this.reasonPhrase(status),
        ...(record.code ? { code: record.code } : {}),
      };
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      // Never leak an internal message or stack to a client.
      message: 'Something went wrong on our side. Please try again.',
      error: 'Internal Server Error',
    };
  }

  private reasonPhrase(status: number): string {
    const name = Object.entries(HttpStatus).find(([, value]) => value === status)?.[0];
    return name
      ? name
          .toLowerCase()
          .split('_')
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(' ')
      : 'Error';
  }
}
