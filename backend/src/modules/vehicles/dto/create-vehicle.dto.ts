import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

export class CreateVehicleDto {
  @ApiProperty() @IsUUID('4') driverId!: string;

  @ApiProperty() @IsUUID('4') vehicleTypeId!: string;

  @ApiProperty({
    example: 'BR01PA1234',
    description: 'Indian registration mark. Spaces are accepted and stripped.',
  })
  @IsString()
  @Matches(/^[A-Za-z]{2}\s?\d{1,2}\s?[A-Za-z]{1,3}\s?\d{4}$/, {
    message: 'registrationNumber must look like BR01PA1234',
  })
  registrationNumber!: string;

  @ApiPropertyOptional({ example: 'Bajaj' })
  @IsOptional() @IsString() @MaxLength(60) make?: string;

  @ApiPropertyOptional({ example: 'RE Compact' })
  @IsOptional() @IsString() @MaxLength(60) model?: string;

  @ApiPropertyOptional({ example: 'Yellow-Green' })
  @IsOptional() @IsString() @MaxLength(40) colour?: string;

  @ApiPropertyOptional({ example: 2021 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1990) @Max(2100) manufactureYear?: number;
}
