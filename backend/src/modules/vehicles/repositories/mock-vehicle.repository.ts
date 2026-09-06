import { Injectable } from '@nestjs/common';
import {
  CreateVehicleInput,
  Uuid,
  Vehicle,
  VehicleType,
  VehicleWithType,
} from '@sawaari/shared';
import { randomUUID } from 'node:crypto';
import { IVehicleRepository } from '../../../common/interfaces';
import { fixtureStore } from '../../../fixtures';

@Injectable()
export class MockVehicleRepository implements IVehicleRepository {
  private get store() {
    return fixtureStore();
  }

  async findById(id: Uuid): Promise<Vehicle | null> {
    return this.store.vehicles.find((vehicle) => vehicle.id === id) ?? null;
  }

  async findAll(): Promise<Vehicle[]> {
    return [...this.store.vehicles];
  }

  async findByDriverId(driverId: Uuid): Promise<VehicleWithType[]> {
    return this.store.vehicles
      .filter((vehicle) => vehicle.driverId === driverId)
      .map((vehicle) => this.attachType(vehicle))
      .filter((vehicle): vehicle is VehicleWithType => vehicle !== null);
  }

  async findWithType(vehicleId: Uuid): Promise<VehicleWithType | null> {
    const vehicle = await this.findById(vehicleId);
    return vehicle ? this.attachType(vehicle) : null;
  }

  async findByRegistrationNumber(registrationNumber: string): Promise<Vehicle | null> {
    const compact = registrationNumber.replace(/\s+/g, '').toUpperCase();
    return (
      this.store.vehicles.find(
        (vehicle) => vehicle.registrationNumber.replace(/\s+/g, '').toUpperCase() === compact,
      ) ?? null
    );
  }

  async create(input: CreateVehicleInput): Promise<Vehicle> {
    const now = new Date().toISOString();
    const vehicle: Vehicle = {
      id: randomUUID(),
      driverId: input.driverId,
      vehicleTypeId: input.vehicleTypeId,
      registrationNumber: input.registrationNumber.replace(/\s+/g, '').toUpperCase(),
      make: input.make ?? null,
      model: input.model ?? null,
      colour: input.colour ?? null,
      manufactureYear: input.manufactureYear ?? null,
      rcNumber: null,
      rcExpiry: null,
      insurancePolicyNumber: null,
      insuranceExpiry: null,
      permitNumber: null,
      permitExpiry: null,
      fitnessExpiry: null,
      pucExpiry: null,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    this.store.vehicles.push(vehicle);
    return vehicle;
  }

  async listVehicleTypes(): Promise<VehicleType[]> {
    return [...this.store.vehicleTypes].sort((a, b) => a.displayOrder - b.displayOrder);
  }

  async findVehicleType(vehicleTypeId: Uuid): Promise<VehicleType | null> {
    return this.store.vehicleTypes.find((type) => type.id === vehicleTypeId) ?? null;
  }

  private attachType(vehicle: Vehicle): VehicleWithType | null {
    const vehicleType = this.store.vehicleTypes.find((type) => type.id === vehicle.vehicleTypeId);
    return vehicleType ? { ...vehicle, vehicleType } : null;
  }
}
