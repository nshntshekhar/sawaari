import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  EarningsPeriod,
  EarningsSummary,
  JwtPayload,
  RideRequest,
  Trip,
  TripDetails,
  TripStatusHistoryEntry,
} from '@sawaari/shared';
import { ApiDataResponse } from '../../common/decorators/api-data-response.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { DomainError } from '../../common/errors/domain.error';
import { WithMeta } from '../../common/interceptors/response.interceptor';
import {
  AcceptTripDto,
  BookRideDto,
  CancelTripDto,
  CompleteTripDto,
  StartTripDto,
  TripQueryDto,
} from './dto/trip.dto';
import { EarningsSummaryModel, TripModel } from './dto/trip.model';
import { EarningsService } from './earnings.service';
import { TripsService } from './trips.service';

@ApiTags('trips')
@Controller()
export class TripsController {
  constructor(
    private readonly trips: TripsService,
    private readonly earnings: EarningsService,
  ) {}

  // -- rider ---------------------------------------------------------------

  @Roles('rider')
  @Post('trips')
  @ApiOperation({
    summary: 'Book a ride',
    description:
      'Opens a ride request for dispatch and a trip in "requested". Refused with 409 ' +
      'SAWAARI_RIDER_BUSY if the rider already has a live trip.',
  })
  @ApiDataResponse(TripModel)
  async book(
    @CurrentUser() caller: JwtPayload,
    @Body() dto: BookRideDto,
  ): Promise<{ trip: Trip; rideRequest: RideRequest }> {
    return this.trips.bookRide(caller.sub, dto);
  }

  @Roles('rider')
  @Get('trips/active')
  @ApiOperation({ summary: 'The rider’s live trip, or null' })
  async activeForRider(@CurrentUser() caller: JwtPayload): Promise<TripDetails | null> {
    return this.trips.activeForRider(caller.sub);
  }

  @Get('trips')
  @ApiOperation({ summary: 'Trip history for the caller' })
  async list(
    @CurrentUser() caller: JwtPayload,
    @Query() query: TripQueryDto,
  ): Promise<WithMeta<Trip[]>> {
    const page = await this.trips.findMany({
      riderId: caller.role === 'rider' ? caller.sub : undefined,
      driverId: caller.role === 'driver' ? caller.driverId : undefined,
      status: query.status as Trip['status'] | undefined,
      fromDate: query.fromDate,
      toDate: query.toDate,
      page: query.page,
      pageSize: query.pageSize,
    });

    return {
      data: page.items,
      meta: {
        page: page.page,
        pageSize: page.pageSize,
        total: page.total,
        totalPages: page.totalPages,
      },
    };
  }

  @Get('trips/:id')
  @ApiOperation({
    summary: 'One trip with rider, driver and vehicle',
    description: 'The start OTP is returned to the rider only; drivers receive it blank.',
  })
  @ApiDataResponse(TripModel)
  async findOne(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() caller: JwtPayload,
  ): Promise<TripDetails> {
    return this.trips.findDetails(id, caller);
  }

  @Get('trips/:id/history')
  @ApiOperation({ summary: 'Every status change on a trip' })
  async history(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<TripStatusHistoryEntry[]> {
    return this.trips.history(id);
  }

  @Post('trips/:id/cancel')
  @ApiOperation({ summary: 'Cancel a trip', description: 'Either side, before it completes.' })
  async cancel(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() caller: JwtPayload,
    @Body() dto: CancelTripDto,
  ): Promise<Trip> {
    return this.trips.cancel(id, caller, dto.reason);
  }

  // -- driver --------------------------------------------------------------

  @Roles('driver')
  @Get('driver/trips/active')
  @ApiOperation({ summary: 'The driver’s live trip, or null' })
  async activeForDriver(@CurrentUser() caller: JwtPayload): Promise<TripDetails | null> {
    return this.trips.activeForDriver(this.driverId(caller));
  }

  @Roles('driver')
  @Post('trips/:id/accept')
  @ApiOperation({
    summary: 'Accept a ride request',
    description: 'Refused with 409 SAWAARI_DRIVER_BUSY if the driver already has a live trip.',
  })
  @ApiDataResponse(TripModel)
  async accept(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() caller: JwtPayload,
    @Body() dto: AcceptTripDto,
  ): Promise<Trip> {
    return this.trips.accept(id, this.driverId(caller), dto.vehicleId);
  }

  @Roles('driver')
  @Post('trips/:id/arrive')
  @ApiOperation({ summary: 'Mark arrival at the pickup point' })
  async arrive(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() caller: JwtPayload,
  ): Promise<Trip> {
    return this.trips.markArrived(id, this.driverId(caller));
  }

  @Roles('driver')
  @Post('trips/:id/start')
  @ApiOperation({
    summary: 'Start the ride with the rider’s OTP',
    description:
      'The only way into "in_progress". A wrong OTP is 400 SAWAARI_OTP_MISMATCH; skipping this ' +
      'step is refused by the database itself.',
  })
  @ApiDataResponse(TripModel)
  async start(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() caller: JwtPayload,
    @Body() dto: StartTripDto,
  ): Promise<Trip> {
    return this.trips.start(id, this.driverId(caller), dto.otp);
  }

  @Roles('driver')
  @Post('trips/:id/complete')
  @ApiOperation({
    summary: 'End the ride',
    description:
      'The client sends distance and duration only. The fare, the commission and the driver ' +
      'earning are computed server-side and are not accepted from a request body.',
  })
  @ApiDataResponse(TripModel)
  async complete(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @CurrentUser() caller: JwtPayload,
    @Body() dto: CompleteTripDto,
  ): Promise<Trip> {
    return this.trips.complete(id, this.driverId(caller), dto);
  }

  @Roles('driver')
  @Get('drivers/me/earnings')
  @ApiOperation({
    summary: 'Earnings for today, this week or this month',
    description: 'Backs the driver Earnings screen. Tips are reported separately from fares.',
  })
  @ApiDataResponse(EarningsSummaryModel)
  async myEarnings(
    @CurrentUser() caller: JwtPayload,
    @Query('period') period: EarningsPeriod = 'today',
  ): Promise<EarningsSummary> {
    return this.earnings.summary(this.driverId(caller), this.parsePeriod(period));
  }

  private driverId(caller: JwtPayload): string {
    if (!caller.driverId) throw DomainError.forbidden('This account is not registered as a driver');
    return caller.driverId;
  }

  private parsePeriod(value: string): EarningsPeriod {
    return value === 'week' || value === 'month' ? value : 'today';
  }
}
