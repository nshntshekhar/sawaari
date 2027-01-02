import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AdminLiveBoard,
  AdminTrip,
  AdminTripOffer,
  JwtPayload,
  Paginated,
  TripLocation,
  TripStatusHistoryEntry,
} from '@sawaari/shared';
import { ApiDataResponse } from '../../common/decorators/api-data-response.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireAdminPermissions } from '../../common/decorators/admin-permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminTripsService } from './admin-trips.service';
import { AdminLiveBoardModel, AdminLiveBoardQueryDto, AdminTripQueryDto } from './dto/admin.dto';

/**
 * Read-only for now. Cancelling and adjusting a trip from the console are
 * OPS-09 and are deliberately not here — a write endpoint without the audit
 * trail and the refund path behind it would be worse than none.
 */
@ApiTags('admin')
@ApiBearerAuth('bearer')
@Roles('admin')
@RequireAdminPermissions('trips.read')
@Controller('admin/trips')
export class AdminTripsController {
  constructor(private readonly trips: AdminTripsService) {}

  @Get('live')
  @ApiOperation({
    summary: 'Every trip currently in flight, with counts and the driver’s last position',
    description:
      'Scoped to the operator’s cities. Statuses requested, accepted, arrived and in_progress.',
  })
  @ApiDataResponse(AdminLiveBoardModel)
  async live(
    @CurrentUser() caller: JwtPayload,
    @Query() query: AdminLiveBoardQueryDto,
  ): Promise<AdminLiveBoard> {
    return this.trips.liveBoard(caller, query.city);
  }

  @Get()
  @ApiOperation({ summary: 'Search and filter every trip the operator may see' })
  async list(
    @CurrentUser() caller: JwtPayload,
    @Query() query: AdminTripQueryDto,
  ): Promise<Paginated<AdminTrip>> {
    return this.trips.list(caller, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One trip, hydrated' })
  async findOne(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminTrip> {
    return this.trips.detail(caller, id);
  }

  @Get(':id/history')
  @ApiOperation({ summary: 'Every status change on a trip, as the triggers recorded it' })
  async history(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TripStatusHistoryEntry[]> {
    return this.trips.history(caller, id);
  }

  @Get(':id/locations')
  @ApiOperation({
    summary: 'The driver’s recorded positions for a trip, oldest first',
    description:
      'The GPS trail the console draws over the route. Capped, because a long ride at one ping ' +
      'every few seconds is thousands of rows and a map with thousands of points on it is not a map.',
  })
  async locations(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TripLocation[]> {
    return this.trips.locations(caller, id);
  }

  @Get(':id/offers')
  @ApiOperation({
    summary: 'The dispatch history: who was offered this ride, who declined, who took it',
    description:
      'One row per offer, oldest wave first, with the driver’s name and how long they took to ' +
      'answer. Empty for a trip booked before dispatch existed, or one a driver accepted directly.',
  })
  async offers(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminTripOffer[]> {
    return this.trips.offers(caller, id);
  }
}
