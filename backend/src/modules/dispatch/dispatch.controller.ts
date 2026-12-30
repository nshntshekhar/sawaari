import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DispatchResult, JwtPayload, Trip, TripOfferWithTrip } from '@sawaari/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { DomainError } from '../../common/errors/domain.error';
import { DeclineOfferDto } from './dto/dispatch.dto';
import { DispatchService } from './dispatch.service';

/**
 * What a driver's phone talks to while it is waiting for work.
 *
 * Deliberately only three endpoints: what am I being asked, yes, and no.
 * Accepting a trip the driver was never offered is not possible here — that
 * is the point of the table.
 */
@ApiTags('dispatch')
@ApiBearerAuth('bearer')
@Roles('driver')
@Controller('driver/offers')
export class DispatchController {
  constructor(private readonly dispatch: DispatchService) {}

  @Get('current')
  @ApiOperation({
    summary: 'The ride being offered to this driver right now, or null',
    description:
      'Carries the whole trip and the seconds left to answer, so the phone has nothing else ' +
      'to fetch before showing the card.',
  })
  async current(@CurrentUser() caller: JwtPayload): Promise<TripOfferWithTrip | null> {
    return this.dispatch.currentOffer(requireDriverId(caller));
  }

  @Post(':id/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Take the ride',
    description:
      'Answers 409 SAWAARI_OFFER_GONE when another driver got there first, which is an ' +
      'ordinary outcome rather than a failure.',
  })
  async accept(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Trip> {
    return this.dispatch.acceptOffer(id, requireDriverId(caller));
  }

  @Post(':id/decline')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Pass on the ride',
    description:
      'The ride moves to the next wave straight away rather than waiting out the timer, ' +
      'provided nobody else in this wave is still thinking about it.',
  })
  async decline(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() _dto: DeclineOfferDto,
  ): Promise<{ redispatched: DispatchResult | null }> {
    const redispatched = await this.dispatch.declineOffer(id, requireDriverId(caller));
    return { redispatched };
  }
}

/** A driver token always carries driverId; this makes the absence loud. */
function requireDriverId(caller: JwtPayload): string {
  if (!caller.driverId) {
    throw DomainError.forbidden('This endpoint is for drivers.');
  }
  return caller.driverId;
}
