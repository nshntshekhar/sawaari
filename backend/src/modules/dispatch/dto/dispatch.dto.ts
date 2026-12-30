import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class DeclineOfferDto {
  @ApiPropertyOptional({
    example: 'too far',
    description:
      'Optional and only ever read in aggregate — the rider is never shown why a driver passed.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
