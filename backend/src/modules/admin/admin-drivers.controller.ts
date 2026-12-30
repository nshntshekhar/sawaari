import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminDriver, AdminDriverBoard, JwtPayload } from '@sawaari/shared';
import { ApiDataResponse } from '../../common/decorators/api-data-response.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireAdminPermissions } from '../../common/decorators/admin-permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminDriversService } from './admin-drivers.service';
import { AdminDriverBoardModel, AdminDriverQueryDto, RejectDriverDto } from './dto/admin.dto';

/**
 * Driver verification (OPS-05).
 *
 * Reading is `drivers.read`, which every console role has. Deciding is
 * `drivers.verify`, which a support agent does not — answering the phone and
 * putting a driver on the road are different jobs.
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
}
