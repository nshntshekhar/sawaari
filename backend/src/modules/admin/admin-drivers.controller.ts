import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminDriver, AdminDriverBoard, JwtPayload } from '@sawaari/shared';
import { ApiDataResponse } from '../../common/decorators/api-data-response.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireAdminPermissions } from '../../common/decorators/admin-permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminDriversService } from './admin-drivers.service';
import { AdminDriverBoardModel, AdminDriverQueryDto, RejectDriverDto } from './dto/admin.dto';
import {
  CreateDriverDto,
  SuspendDriverDto,
  UpdateDriverDto,
  UpdateVehicleDto,
  VehicleDto,
} from './dto/driver-record.dto';

/**
 * Driver verification (OPS-05).
 *
 * Driver records (OPS-06) live here too.
 *
 * Three permissions, deliberately separate. Reading is `drivers.read`, which
 * every console role has. Deciding whether somebody may drive is
 * `drivers.verify`. Creating, editing and suspending is `drivers.write`. A
 * support agent answering the phone has only the first: calming a caller down
 * and taking somebody off the road are different jobs.
 */
@ApiTags('admin')
@ApiBearerAuth('bearer')
@Roles('admin')
@Controller('admin/drivers')
export class AdminDriversController {
  constructor(private readonly drivers: AdminDriversService) {}

  @Get()
  @RequireAdminPermissions('drivers.read')
  @ApiOperation({
    summary: 'The driver list, with verification counts',
    description:
      'Oldest application first, so whoever has waited longest is at the top. Scoped to the ' +
      'operator’s cities. Each driver carries every document with its expiry worked out.',
  })
  @ApiDataResponse(AdminDriverBoardModel)
  async board(
    @CurrentUser() caller: JwtPayload,
    @Query() query: AdminDriverQueryDto,
  ): Promise<AdminDriverBoard> {
    return this.drivers.board(caller, query);
  }

  @Get(':id')
  @RequireAdminPermissions('drivers.read')
  @ApiOperation({ summary: 'One driver, with their vehicles and documents' })
  async findOne(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminDriver> {
    return this.drivers.findOne(caller, id);
  }

  @Post(':id/verify')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('drivers.verify')
  @ApiOperation({
    summary: 'Approve a driver',
    description:
      'Refused if any document has expired, or if the driver is mid-trip. Idempotent: ' +
      'approving an already-verified driver returns them unchanged.',
  })
  async verify(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminDriver> {
    return this.drivers.approve(caller, id);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('drivers.verify')
  @ApiOperation({
    summary: 'Reject a driver, with a reason they will be shown',
    description: 'Also takes them offline, so a rejected driver cannot be dispatched.',
  })
  async reject(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectDriverDto,
  ): Promise<AdminDriver> {
    return this.drivers.reject(caller, id, dto.reason);
  }

  // -- OPS-06: creating, editing and taking off the road ---------------------

  @Post()
  @RequireAdminPermissions('drivers.write')
  @ApiOperation({
    summary: 'Put a new driver on the books',
    description:
      'Creates the person, the driver and their first vehicle in one transaction. This is the ' +
      'only way onto the platform — there is no signup, and OTP sign-in refuses a phone it ' +
      'does not know. The driver lands at documents_submitted and appears in the verification ' +
      'queue; whoever fills this in does not also decide they are fit to drive.',
  })
  async create(
    @CurrentUser() caller: JwtPayload,
    @Body() dto: CreateDriverDto,
  ): Promise<AdminDriver> {
    return this.drivers.create(caller, dto);
  }

  @Patch(':id')
  @RequireAdminPermissions('drivers.write')
  @ApiOperation({
    summary: 'Edit a driver’s details',
    description:
      'Only the fields sent are changed; sending null clears one. Verification status and ' +
      'availability are not editable here — they have endpoints of their own so that every ' +
      'change carries a reason and an operator.',
  })
  async update(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDriverDto,
  ): Promise<AdminDriver> {
    return this.drivers.update(caller, id, dto);
  }

  @Post(':id/suspend')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('drivers.write')
  @ApiOperation({
    summary: 'Take a driver off the road',
    description:
      'Refused while they are on a trip — a rider is in the vehicle. Needs a reason of at ' +
      'least ten characters, recorded with the operator’s name and kept permanently. Also ' +
      'takes them offline, so nothing can be dispatched to them.',
  })
  async suspend(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendDriverDto,
  ): Promise<AdminDriver> {
    return this.drivers.suspend(caller, id, dto.reason);
  }

  @Post(':id/reinstate')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('drivers.write')
  @ApiOperation({
    summary: 'Put a suspended driver back on the road',
    description: 'Clears the suspension reason, so nobody carries a stale accusation.',
  })
  async reinstate(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminDriver> {
    return this.drivers.reinstate(caller, id);
  }

  @Post(':id/vehicles')
  @RequireAdminPermissions('drivers.write')
  @ApiOperation({ summary: 'Add a vehicle to a driver' })
  async addVehicle(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VehicleDto,
  ): Promise<AdminDriver> {
    return this.drivers.addVehicle(caller, id, dto);
  }

  @Patch(':id/vehicles/:vehicleId')
  @RequireAdminPermissions('drivers.write')
  @ApiOperation({ summary: 'Edit one of a driver’s vehicles' })
  async updateVehicle(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
    @Body() dto: UpdateVehicleDto,
  ): Promise<AdminDriver> {
    return this.drivers.updateVehicle(caller, id, vehicleId, dto);
  }

  @Post(':id/vehicles/:vehicleId/retire')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('drivers.write')
  @ApiOperation({
    summary: 'Retire a vehicle',
    description:
      'Marks it inactive rather than deleting it: trips reference it, and the plate on a ride ' +
      'from last month has to stay readable. Refused while it is the driver’s active vehicle.',
  })
  async retireVehicle(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('vehicleId', ParseUUIDPipe) vehicleId: string,
  ): Promise<AdminDriver> {
    return this.drivers.retireVehicle(caller, id, vehicleId);
  }
}
