import { CreateVehicleInput, Uuid, Vehicle, VehicleType, VehicleWithType } from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

export interface IVehicleRepository extends IDataSource<Vehicle, Uuid> {
  findByDriverId(driverId: Uuid): Promise<VehicleWithType[]>;
  findWithType(vehicleId: Uuid): Promise<VehicleWithType | null>;
  findByRegistrationNumber(registrationNumber: string): Promise<Vehicle | null>;
  create(input: CreateVehicleInput): Promise<Vehicle>;
  listVehicleTypes(): Promise<VehicleType[]>;
  findVehicleType(vehicleTypeId: Uuid): Promise<VehicleType | null>;
}
