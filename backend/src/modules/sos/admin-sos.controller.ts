import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminSosAlert, AdminSosBoard, JwtPayload } from '@sawaari/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireAdminPermissions } from '../../common/decorators/admin-permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminSosService } from './admin-sos.service';
import { AdminSosQueryDto, ResolveSosDto } from './dto/sos.dto';

/**
 * The SOS inbox (OPS-07).
 *
 * Reading is `sos.read` and answering is `sos.write`. Both sit with the
 * support agent and the ops manager rather than only with an administrator:
 * an alarm at two in the morning has to be answerable by whoever is actually
 * on shift.
 */
@ApiTags('admin')
@ApiBearerAuth('bearer')
@Roles('admin')
@Controller('admin/sos')
export class AdminSosController {
  constructor(private readonly sos: AdminSosService) {}

  @Get()
  @RequireAdminPermissions('sos.read')
  @ApiOperation({
    summary: 'The SOS inbox: open alerts first, oldest first within those',
    description:
      'Defaults to alerts that still need somebody — raised and acknowledged. The alarm nobody ' +
      'has touched for eleven minutes sorts above the one that arrived a moment ago. An alert ' +
      'raised outside a ride has no city and is shown to every operator, because for a panic ' +
      'button the wrong person seeing it beats nobody seeing it.',
  })
  async board(
    @CurrentUser() caller: JwtPayload,
    @Query() query: AdminSosQueryDto,
  ): Promise<AdminSosBoard> {
    return this.sos.board(caller, query);
  }

  @Get(':id')
  @RequireAdminPermissions('sos.read')
  @ApiOperation({ summary: 'One alert, with the people and the ride attached' })
  async findOne(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminSosAlert> {
    return this.sos.findOne(caller, id);
  }

  @Post(':id/acknowledge')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('sos.write')
  @ApiOperation({
    summary: 'Pick up an alert',
    description:
      'Records which operator took it. Refused on an alert somebody else has already picked ' +
      'up — two people answering the same alarm is the case this exists for.',
  })
  async acknowledge(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminSosAlert> {
    return this.sos.acknowledge(caller, id);
  }

  @Post(':id/resolve')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermissions('sos.write')
  @ApiOperation({
    summary: 'Close an alert, genuine or false alarm',
    description:
      'Needs a reason, including — especially — when closing it as a false alarm. Refused on ' +
      'an alert nobody has acknowledged: somebody has to have looked at it first.',
  })
  async resolve(
    @CurrentUser() caller: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ResolveSosDto,
  ): Promise<AdminSosAlert> {
    return this.sos.resolve(caller, id, body);
  }
}
