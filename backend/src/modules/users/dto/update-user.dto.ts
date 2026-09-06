import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PAYMENT_METHOD, SUPPORTED_LANGUAGE } from '@sawaari/shared';
import { GeoPointDto } from '../../../common/dto/geo-point.dto';

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'Rahul Kumar' })
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) fullName?: string;

  @ApiPropertyOptional({ example: 'rahul.kumar@example.com' })
  @IsOptional() @IsEmail() email?: string;

  @ApiPropertyOptional({ enum: SUPPORTED_LANGUAGE })
  @IsOptional() @IsIn(SUPPORTED_LANGUAGE as readonly string[]) preferredLanguage?: string;

  @ApiPropertyOptional({ example: 'Patna' })
  @IsOptional() @IsString() @MaxLength(80) city?: string;

  @ApiPropertyOptional({ example: 'Flat 3B, Ashiana Nagar, Patna' })
  @IsOptional() @IsString() @MaxLength(500) homeAddress?: string;

  @ApiPropertyOptional({ type: GeoPointDto })
  @IsOptional() @ValidateNested() @Type(() => GeoPointDto) homeLocation?: GeoPointDto;

  @ApiPropertyOptional({ example: 'Biscomaun Bhawan, Gandhi Maidan, Patna' })
  @IsOptional() @IsString() @MaxLength(500) workAddress?: string;

  @ApiPropertyOptional({ type: GeoPointDto })
  @IsOptional() @ValidateNested() @Type(() => GeoPointDto) workLocation?: GeoPointDto;

  @ApiPropertyOptional({ enum: PAYMENT_METHOD })
  @IsOptional() @IsIn(PAYMENT_METHOD as readonly string[]) defaultPaymentMethod?: string;
}
