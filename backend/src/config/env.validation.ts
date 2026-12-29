import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  validateSync,
  ValidateIf,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

/** '1', 'true', 'yes', 'on' are true; everything else is false. */
const toBoolean = ({ value }: { value: unknown }): boolean =>
  typeof value === 'boolean' ? value : ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());

const toInt = ({ value }: { value: unknown }): number => Number.parseInt(String(value), 10);

/**
 * The complete contract between this process and its environment.
 *
 * Anything the code reads from `process.env` is declared here. Startup fails
 * with the list of offending variables rather than surfacing as a null three
 * requests later.
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsString()
  @IsNotEmpty()
  API_PREFIX: string = 'api/v1';

  // -- data source ---------------------------------------------------------

  @Transform(toBoolean)
  @IsBoolean()
  USE_MOCK_DATA: boolean = true;

  /** Required only when the Postgres repositories are the ones in play. */
  @ValidateIf((env: EnvironmentVariables) => env.USE_MOCK_DATA === false)
  @IsString()
  @IsNotEmpty({
    message: 'DATABASE_URL is required when USE_MOCK_DATA is false',
  })
  DATABASE_URL: string = '';

  @Transform(toBoolean)
  @IsBoolean()
  DATABASE_SSL: boolean = false;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(100)
  DATABASE_POOL_MAX: number = 10;

  // -- auth ----------------------------------------------------------------

  @IsString()
  @MinLength(32, { message: 'JWT_SECRET must be at least 32 characters' })
  JWT_SECRET!: string;

  @IsString()
  @IsNotEmpty()
  JWT_ACCESS_EXPIRES_IN: string = '15m';

  @IsString()
  @MinLength(32, { message: 'JWT_REFRESH_SECRET must be at least 32 characters' })
  JWT_REFRESH_SECRET!: string;

  @IsString()
  @IsNotEmpty()
  JWT_REFRESH_EXPIRES_IN: string = '30d';

  // -- security ------------------------------------------------------------

  @IsString()
  @IsNotEmpty({ message: 'CORS_ORIGINS must list allowed origins explicitly; "*" is not accepted' })
  CORS_ORIGINS: string = 'http://localhost:8081,http://localhost:5173';

  @Transform(toInt)
  @IsInt()
  @Min(1)
  THROTTLE_AUTH_LIMIT: number = 5;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  THROTTLE_AUTH_TTL_SECONDS: number = 60;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  THROTTLE_GLOBAL_LIMIT: number = 120;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  THROTTLE_GLOBAL_TTL_SECONDS: number = 60;

  // -- observability -------------------------------------------------------

  @IsOptional()
  @IsString()
  LOG_LEVEL: string = 'info';

  @Transform(toBoolean)
  @IsBoolean()
  LOG_PRETTY: boolean = false;

  @Transform(toBoolean)
  @IsBoolean()
  SWAGGER_ENABLED: boolean = true;
}

/**
 * Passed to ConfigModule.forRoot({ validate }). Throws on the first bad
 * environment, listing every problem at once so a misconfigured deploy is one
 * fix rather than five restarts.
 */
export function validateEnv(raw: Record<string, unknown>): EnvironmentVariables {
  const config = plainToInstance(EnvironmentVariables, raw, {
    enableImplicitConversion: false,
    exposeDefaultValues: true,
  });

  const errors = validateSync(config, { skipMissingProperties: false, whitelist: false });

  if (errors.length > 0) {
    const details = errors
      .map((e) => `  - ${e.property}: ${Object.values(e.constraints ?? {}).join('; ')}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}\n\nSee backend/.env.example.`);
  }

  if (config.CORS_ORIGINS.trim() === '*') {
    throw new Error('Invalid environment configuration: CORS_ORIGINS must not be "*".');
  }

  return config;
}
