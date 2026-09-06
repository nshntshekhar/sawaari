import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class SubmitRatingDto {
  @ApiProperty({ minimum: 1, maximum: 5, example: 5 })
  @Type(() => Number) @IsInt() @Min(1) @Max(5) score!: number;

  @ApiPropertyOptional({ example: ['Safe driving', 'Clean vehicle', 'On time'] })
  @IsOptional() @IsArray() @ArrayMaxSize(8) @IsString({ each: true }) tags?: string[];

  @ApiPropertyOptional({ example: 'Bahut accha ride tha.' })
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;

  @ApiPropertyOptional({
    example: 10,
    description: 'Goes entirely to the driver. Outside the fare and outside the commission base.',
  })
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1000)
  tipAmount?: number;
}
