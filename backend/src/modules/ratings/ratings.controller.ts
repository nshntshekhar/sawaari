import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtPayload, Rating } from '@sawaari/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { SubmitRatingDto } from './dto/submit-rating.dto';
import { RatingsService } from './ratings.service';

@ApiTags('ratings')
@Controller()
export class RatingsController {
  constructor(private readonly ratings: RatingsService) {}

  @Post('trips/:id/rating')
  @ApiOperation({
    summary: 'Rate the other side of a completed trip',
    description: 'The Rate & Pay screen. One rating per side; a tip may ride along.',
  })
  async submit(
    @Param('id', new ParseUUIDPipe({ version: '4' })) tripId: string,
    @CurrentUser() caller: JwtPayload,
    @Body() dto: SubmitRatingDto,
  ): Promise<Rating> {
    return this.ratings.submit(tripId, caller, dto);
  }

  @Get('trips/:id/ratings')
  @ApiOperation({ summary: 'Both sides’ ratings for a trip' })
  async forTrip(
    @Param('id', new ParseUUIDPipe({ version: '4' })) tripId: string,
  ): Promise<Rating[]> {
    return this.ratings.forTrip(tripId);
  }

  @Get('drivers/:driverId/ratings')
  @ApiOperation({ summary: 'Recent ratings for a driver' })
  async forDriver(
    @Param('driverId', new ParseUUIDPipe({ version: '4' })) driverId: string,
  ): Promise<Rating[]> {
    return this.ratings.forDriver(driverId);
  }
}
