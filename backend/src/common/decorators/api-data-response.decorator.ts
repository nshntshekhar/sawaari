import { applyDecorators, Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';

/**
 * Documents the { data, meta? } envelope that ResponseInterceptor applies, so
 * the generated OpenAPI contract matches what the app actually receives.
 */
export const ApiDataResponse = <TModel extends Type<unknown>>(
  model: TModel,
  options?: { isArray?: boolean; description?: string },
) =>
  applyDecorators(
    ApiExtraModels(model),
    ApiOkResponse({
      description: options?.description,
      schema: {
        type: 'object',
        required: ['data'],
        properties: {
          data: options?.isArray
            ? { type: 'array', items: { $ref: getSchemaPath(model) } }
            : { $ref: getSchemaPath(model) },
          meta: {
            type: 'object',
            nullable: true,
            properties: {
              page: { type: 'integer', example: 1 },
              pageSize: { type: 'integer', example: 20 },
              total: { type: 'integer', example: 137 },
              totalPages: { type: 'integer', example: 7 },
            },
          },
        },
      },
    }),
  );
