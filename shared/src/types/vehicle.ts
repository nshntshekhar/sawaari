import type { IsoDate, IsoDateTime, Uuid } from './common';
import type { VehicleStatus, VehicleTypeCode } from './enums';

/** public.vehicle_types */
export interface VehicleType {
  id: Uuid;
  code: VehicleTypeCode;
  name: string;
  tagline: string | null;
  description: string | null;
  /** Maps to an illustration in the app; not a URL. */
  iconKey: string;
  seatCapacity: number;
  displayOrder: number;
  isActive: boolean;
}

/** public.vehicles */
export interface Vehicle {
  id: Uuid;
  driverId: Uuid;
  vehicleTypeId: Uuid;
  /** As printed on the plate, e.g. 'BR01PA1234'. */
  registrationNumber: string;
  make: string | null;
  model: string | null;
  colour: string | null;
  manufactureYear: number | null;
  rcNumber: string | null;
  rcExpiry: IsoDate | null;
  insurancePolicyNumber: string | null;
  insuranceExpiry: IsoDate | null;
  permitNumber: string | null;
  permitExpiry: IsoDate | null;
  fitnessExpiry: IsoDate | null;
  pucExpiry: IsoDate | null;
  status: VehicleStatus;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** Vehicle plus its type, which is what every screen actually needs. */
export interface VehicleWithType extends Vehicle {
  vehicleType: VehicleType;
}

export interface CreateVehicleInput {
  driverId: Uuid;
  vehicleTypeId: Uuid;
  registrationNumber: string;
  make?: string | null;
  model?: string | null;
  colour?: string | null;
  manufactureYear?: number | null;
}

/**
 * 'BR01PA1234' -> 'BR 01 PA 1234'. The plate is stored unspaced (the schema's
 * format check strips spaces) and spaced only for display.
 */
export const formatRegistrationNumber = (registrationNumber: string): string => {
  const compact = registrationNumber.replace(/\s+/g, '').toUpperCase();
  const match = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{4})$/.exec(compact);
  return match ? `${match[1]} ${match[2]} ${match[3]} ${match[4]}` : compact;
};
