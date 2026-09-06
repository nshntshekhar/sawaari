import { Inject, Injectable } from '@nestjs/common';
import { Uuid, Vehicle, VehicleType, VehicleWithType } from '@sawaari/shared';
import { VEHICLE_REPOSITORY } from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import { IVehicleRepository } from '../../common/interfaces';
import { CreateVehicleDto } from './dto/create-vehicle.dto';

@Injectable()
export class VehiclesService {
  constructor(@Inject(VEHICLE_REPOSITORY) private readonly vehicles: IVehicleRepository) {}

  async listTypes(): Promise<VehicleType[]> {
    return (await this.vehicles.listVehicleTypes()).filter((type) => type.isActive);
  }

  async findOne(id: Uuid): Promise<VehicleWithType> {
    const vehicle = await this.vehicles.findWithType(id);
    if (!vehicle) throw DomainError.notFound('Vehicle', id);
    return vehicle;
  }

  async listForDriver(driverId: Uuid): Promise<VehicleWithType[]> {
    return this.vehicles.findByDriverId(driverId);
  }

  async create(dto: CreateVehicleDto): Promise<Vehicle> {
    const existing = await this.vehicles.findByRegistrationNumber(dto.registrationNumber);
    if (existing) {
      throw DomainError.promoInvalid(
        `${dto.registrationNumber} is already registered on Sawaari`,
      );
    }
    const type = await this.vehicles.findVehicleType(dto.vehicleTypeId);
    if (!type) throw DomainError.notFound('Vehicle type', dto.vehicleTypeId);
    return this.vehicles.create(dto);
  }
}
