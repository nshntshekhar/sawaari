import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Vehicle, VehicleType, VehicleWithType } from '@sawaari/shared';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { VehiclesService } from './vehicles.service';

@ApiTags('vehicles')
@Controller()
export class VehiclesController {
  constructor(private readonly vehicles: VehiclesService) {}

  @Public()
  @Get('vehicle-types')
  @ApiOperation({
    summary: 'Ride types Sawaari runs',
    description: 'Public so the rider Home screen can render before sign-in.',
  })
  async listTypes(): Promise<VehicleType[]> {
    return this.vehicles.listTypes();
  }

  @Get('vehicles/:id')
  @ApiOperation({ summary: 'One vehicle with its ride type' })
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<VehicleWithType> {
    return this.vehicles.findOne(id);
  }

  @Get('drivers/:driverId/vehicles')
  @ApiOperation({ summary: 'Every vehicle a driver has registered' })
  async listForDriver(
    @Param('driverId', new ParseUUIDPipe({ version: '4' })) driverId: string,
  ): Promise<VehicleWithType[]> {
    return this.vehicles.listForDriver(driverId);
  }

  @Roles('admin')
  @Post('vehicles')
  @ApiOperation({ summary: 'Register a vehicle', description: 'Onboarding; ops-only for now.' })
  async create(@Body() dto: CreateVehicleDto): Promise<Vehicle> {
    return this.vehicles.create(dto);
  }
}
