import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CommissionBreakdown, FareBreakdown, PromoCode, RideEstimate } from '@sawaari/shared';
import { ApiDataResponse } from '../../common/decorators/api-data-response.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { EstimateRideDto } from './dto/estimate-ride.dto';
import { FareQuoteDto } from './dto/fare-quote.dto';
import {
  CommissionBreakdownModel,
  FareBreakdownModel,
  PromoCodeModel,
  RideEstimateModel,
} from './dto/responses.dto';
import { PricingService } from './pricing.service';

@ApiTags('pricing')
@Controller('pricing')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Post('estimate')
  @ApiOperation({
    summary: 'Quote every ride type for a pickup and drop',
    description:
      'Powers the ride-type list on the rider Home screen. Distance and duration come from the ' +
      'route estimator; each quote is priced with the same arithmetic the database applies on ' +
      'completion.',
  })
  @ApiDataResponse(RideEstimateModel)
  async estimate(@Body() dto: EstimateRideDto): Promise<RideEstimate> {
    return this.pricing.estimateRide(dto);
  }

  @Post('quote')
  @ApiOperation({
    summary: 'Price one ride type for a known distance and duration',
    description: 'Mirrors fn_calculate_fare in database/schema.sql.',
  })
  @ApiDataResponse(FareBreakdownModel)
  async quote(@Body() dto: FareQuoteDto): Promise<FareBreakdown> {
    return this.pricing.calculateFare(dto);
  }

  @Post('commission')
  @ApiOperation({
    summary: 'Split a fare into commission and driver earning',
    description: 'Mirrors fn_trip_commission. ₹90 at 15% leaves the driver ₹76.50.',
  })
  @ApiDataResponse(CommissionBreakdownModel)
  async commission(
    @Body() dto: { city: string; vehicleTypeId: string; totalFare: number },
  ): Promise<CommissionBreakdown> {
    return this.pricing.calculateCommission(dto.city, dto.vehicleTypeId, dto.totalFare);
  }

  @Public()
  @Get('fare-rules')
  @ApiOperation({ summary: 'Published fare rules for a city' })
  async fareRules(@Query('city') city: string) {
    return this.pricing.listFareRules(city ?? 'Patna');
  }

  @Get('promo/:code')
  @ApiOperation({ summary: 'Validate a promo code the rider typed' })
  @ApiDataResponse(PromoCodeModel)
  async promo(@Param('code') code: string): Promise<PromoCode> {
    return this.pricing.findPromoByCode(code);
  }
}
