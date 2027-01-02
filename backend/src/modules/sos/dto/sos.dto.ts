import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { MIN_SOS_RESOLUTION_LENGTH, SOS_STATUS, SosStatus } from '@sawaari/shared';

/** Same helper shape the admin DTOs use: repeat the param, or comma-separate. */
const toStringArray = ({ value }: { value: unknown }): string[] | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const list = Array.isArray(value) ? value : String(value).split(',');
  return list.map((item) => String(item).trim()).filter((item) => item.length > 0);
};

const toBoolean = ({ value }: { value: unknown }): boolean | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  return ['true', '1', 'yes'].includes(String(value).toLowerCase());
};

export class AdminSosQueryDto {
  @ApiPropertyOptional({
    isArray: true,
    enum: SOS_STATUS,
    description: 'Repeat the parameter or pass a comma-separated list.',
  })
  @IsOptional()
  @Transform(toStringArray)
  @IsIn(SOS_STATUS, { each: true })
  status?: SosStatus[];

  @ApiPropertyOptional({ example: 'Patna', description: 'One city, or a comma-separated list.' })
  @IsOptional()
  @Transform(toStringArray)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  cities?: string[];

  @ApiPropertyOptional({
    description:
      'Include alerts that are already closed. The inbox defaults to the open ones, because ' +
      'those are the ones somebody still has to do something about.',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeClosed?: boolean;
}

export class ResolveSosDto {
  @ApiProperty({
    example: 'Spoke to the rider. Driver had taken a diversion for roadworks; both are fine.',
    description:
      'What it turned out to be. Kept permanently and read back long afterwards, so the ' +
      'database enforces the same minimum length.',
  })
  @IsString()
  @Length(MIN_SOS_RESOLUTION_LENGTH, 1000)
  resolutionNote!: string;

  @ApiPropertyOptional({
    description: 'Close it as a false alarm rather than a genuine incident.',
    default: false,
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  falseAlarm?: boolean;
}
