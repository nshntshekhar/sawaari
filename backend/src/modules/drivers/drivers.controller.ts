import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Driver, DriverProfile, JwtPayload, NearbyDriver } from '@sawaari/shared';
import { ApiDataResponse } from '../../common/decorators/api-data-response.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { DomainError } from '../../common/errors/domain.error';
import {
  DriverProfileModel,
  NearbyDriversQueryDto,
  SetAvailabilityDto,
  UpdateLocationDto,
} from './dto/driver.dto';
import { DriversService } from './drivers.service';

@ApiTags('drivers')
@Controller('drivers')
export class DriversController {
  constructor(private readonly drivers: DriversService) {}

  @Roles('driver')
  @Get('me')
  @ApiOperation({ summary: 'The signed-in driver' })
  async me(@CurrentUser() caller: JwtPayload): Promise<Driver> {
    return this.drivers.findOne(this.requireDriverId(caller));
  }

  @Roles('driver')
  @Patch('me/availability')
  @ApiOperation({
    summary: 'Go online or offline',
    description: 'The Dashboard toggle. on_trip is set by the trip lifecycle, never by a client.',
  })
  async setAvailability(
    @CurrentUser() caller: JwtPayload,
    @Body() dto: SetAvailabilityDto,
  ): Promise<Driver> {
    return this.drivers.setAvailability(this.requireDriverId(caller), dto.availability);
  }

  @Roles('driver')
  @Post('me/location')
  @ApiOperation({ summary: 'Report the driver’s position', description: 'Called every few seconds while online.' })
  async updateLocation(
    @CurrentUser() caller: JwtPayload,
    @Body() dto: UpdateLocationDto,
  ): Promise<Driver> {
    return this.drivers.updateLocation({ driverId: this.requireDriverId(caller), ...dto });
  }

  @Get('nearby')
  @ApiOperation({
    summary: 'Verified, online drivers near a point',
    description: 'Backs dispatch. The Postgres implementation calls fn_nearby_drivers directly.',
  })
  async nearby(@Query() query: NearbyDriversQueryDto): Promise<NearbyDriver[]> {
    return this.drivers.findNearby(
      { longitude: query.longitude, latitude: query.latitude },
      query.vehicleTypeId,
      query.radiusMetres,
      query.limit,
    );
  }

  @Get(':id/profile')
  @ApiOperation({ summary: 'What the rider sees once a driver is assigned' })
  @ApiDataResponse(DriverProfileModel)
  async profile(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<DriverProfile> {
    return this.drivers.profile(id);
  }

  private requireDriverId(caller: JwtPayload): string {
    if (!caller.driverId) throw DomainError.forbidden('This account is not registered as a driver');
    return caller.driverId;
  }
}
