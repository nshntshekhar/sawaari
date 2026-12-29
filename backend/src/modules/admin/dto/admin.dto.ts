import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ADMIN_ROLE, TRIP_STATUS, TripStatus } from '@sawaari/shared';

export class AdminLoginDto {
  @ApiProperty({ example: 'kavita.sharma@sawaari.in' })
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(160)
  email!: string;

  @ApiProperty({
    example: 'Sawaari@123',
    description: 'The seeded demo password for every console account.',
  })
  @IsString()
  @Length(8, 128)
  password!: string;
}

export class AdminRefreshDto {
  @ApiProperty()
  @IsString()
  refreshToken!: string;
}

/** Comma-separated query values arrive as a string; normalise to an array. */
const toStringArray = ({ value }: { value: unknown }): string[] | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const list = Array.isArray(value) ? value : String(value).split(',');
  const cleaned = list.map((item) => String(item).trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : undefined;
};

export class AdminTripQueryDto {
  @ApiPropertyOptional({
    isArray: true,
    enum: TRIP_STATUS,
    description: 'Repeat the parameter or pass a comma-separated list.',
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsIn(TRIP_STATUS, { each: true })
  status?: TripStatus[];

  @ApiPropertyOptional({ example: 'Patna', description: 'One city, or a comma-separated list.' })
  @IsOptional()
  @Transform(toStringArray)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  cities?: string[];

  @ApiPropertyOptional({ example: 'SWR-PAT001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  riderId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  driverId?: string;

  @ApiPropertyOptional({ example: '2026-09-06T00:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  fromDate?: string;

  @ApiPropertyOptional({ example: '2026-09-06T23:59:59.999Z' })
  @IsOptional()
  @IsISO8601()
  toDate?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

export class AdminLiveBoardQueryDto {
  @ApiPropertyOptional({ example: 'Patna' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;
}

// -- Swagger response models ------------------------------------------------

export class AdminUserModel {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'Kavita Sharma' }) fullName!: string;
  @ApiProperty({ example: 'kavita.sharma@sawaari.in' }) email!: string;
  @ApiProperty({ nullable: true, example: '+919431000002' }) phone!: string | null;
  @ApiProperty({ enum: ADMIN_ROLE }) role!: string;
  @ApiProperty({
    nullable: true,
    isArray: true,
    type: String,
    description: 'Null means every city.',
  })
  cityScope!: string[] | null;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({ nullable: true }) lastLoginAt!: string | null;
  @ApiProperty() createdAt!: string;
}

export class AdminSessionModel {
  @ApiProperty() accessToken!: string;
  @ApiProperty() refreshToken!: string;
  @ApiProperty({ example: 900 }) expiresIn!: number;
  @ApiProperty({ example: 'Bearer' }) tokenType!: string;
  @ApiProperty({ type: AdminUserModel }) admin!: AdminUserModel;
  @ApiProperty({ isArray: true, type: String, example: ['trips.read', 'sos.write'] })
  permissions!: string[];
}

export class AdminProfileModel {
  @ApiProperty({ type: AdminUserModel }) admin!: AdminUserModel;
  @ApiProperty({ isArray: true, type: String }) permissions!: string[];
}

export class AdminTripCountsModel {
  @ApiProperty() requested!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() arrived!: number;
  @ApiProperty() inProgress!: number;
  @ApiProperty({ description: 'Live trips with no driver yet.' }) unassigned!: number;
}

export class AdminLiveBoardModel {
  @ApiProperty({ isArray: true, type: Object }) trips!: unknown[];
  @ApiProperty({ type: AdminTripCountsModel }) counts!: AdminTripCountsModel;
  @ApiProperty({ isArray: true, type: String }) cities!: string[];
  @ApiProperty() asOf!: string;
}
