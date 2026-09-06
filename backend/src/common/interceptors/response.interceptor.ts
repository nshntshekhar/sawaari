import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { ApiResponse, ResponseMeta } from '@sawaari/shared';

/** A handler may return this to attach meta without shaping the envelope itself. */
export interface WithMeta<T> {
  data: T;
  meta: ResponseMeta;
}

const hasMeta = <T>(value: unknown): value is WithMeta<T> =>
  typeof value === 'object' && value !== null && 'data' in value && 'meta' in value;

/**
 * Wraps every successful response as { data, meta? }.
 *
 * Controllers return plain domain objects; this is the only place the envelope
 * is applied, so the mobile API client can unwrap uniformly.
 */
@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<T, ApiResponse<T>> {
  intercept(_context: ExecutionContext, next: CallHandler<T>): Observable<ApiResponse<T>> {
    return next.handle().pipe(
      map((payload): ApiResponse<T> => {
        if (hasMeta<T>(payload)) {
          return { data: payload.data, meta: payload.meta };
        }
        return { data: payload };
      }),
    );
  }
}
