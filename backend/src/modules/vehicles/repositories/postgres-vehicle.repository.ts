import { Injectable } from '@nestjs/common';
import {
  CreateVehicleInput,
  Uuid,
  Vehicle,
  VehicleType,
  VehicleWithType,
} from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import { toBool, toInt, toIsoDate, toIsoRequired, toText } from '../../../database/row-mappers';
import { IVehicleRepository } from '../../../common/interfaces';

type Row = Record<string, unknown>;

@Injectable()
export class PostgresVehicleRepository implements IVehicleRepository {
  constructor(private readonly db: DatabaseService) {}

  async findById(id: Uuid): Promise<Vehicle | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT * FROM vehicles WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    return row ? this.toVehicle(row) : null;
  }

  async findAll(): Promise<Vehicle[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM vehicles WHERE deleted_at IS NULL ORDER BY created_at`,
    );
    return rows.map((row) => this.toVehicle(row));
  }

  async findByDriverId(driverId: Uuid): Promise<VehicleWithType[]> {
    const rows = await this.db.query<Row>(
      `SELECT v.*, to_jsonb(vt.*) AS vehicle_type
         FROM vehicles v
         JOIN vehicle_types vt ON vt.id = v.vehicle_type_id
        WHERE v.driver_id = $1 AND v.deleted_at IS NULL
        ORDER BY v.created_at`,
      [driverId],
    );
    return rows.map((row) => this.toVehicleWithType(row));
  }

  async findWithType(vehicleId: Uuid): Promise<VehicleWithType | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT v.*, to_jsonb(vt.*) AS vehicle_type
         FROM vehicles v
         JOIN vehicle_types vt ON vt.id = v.vehicle_type_id
        WHERE v.id = $1 AND v.deleted_at IS NULL`,
      [vehicleId],
    );
    return row ? this.toVehicleWithType(row) : null;
  }

  async findByRegistrationNumber(registrationNumber: string): Promise<Vehicle | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT * FROM vehicles
        WHERE upper(replace(registration_number, ' ', '')) = upper(replace($1, ' ', ''))
          AND deleted_at IS NULL`,
      [registrationNumber],
    );
    return row ? this.toVehicle(row) : null;
  }

  async create(input: CreateVehicleInput): Promise<Vehicle> {
    const row = await this.db.queryOne<Row>(
      `INSERT INTO vehicles (driver_id, vehicle_type_id, registration_number, make, model, colour, manufacture_year)
       VALUES ($1, $2, upper(replace($3, ' ', '')), $4, $5, $6, $7)
       RETURNING *`,
      [
        input.driverId,
        input.vehicleTypeId,
        input.registrationNumber,
        input.make ?? null,
        input.model ?? null,
        input.colour ?? null,
        input.manufactureYear ?? null,
      ],
    );
    return this.toVehicle(row as Row);
  }

  async listVehicleTypes(): Promise<VehicleType[]> {
    const rows = await this.db.query<Row>(
      `SELECT * FROM vehicle_types ORDER BY display_order`,
    );
    return rows.map((row) => this.toVehicleType(row));
  }

  async findVehicleType(vehicleTypeId: Uuid): Promise<VehicleType | null> {
    const row = await this.db.queryOne<Row>(`SELECT * FROM vehicle_types WHERE id = $1`, [
      vehicleTypeId,
    ]);
    return row ? this.toVehicleType(row) : null;
  }

  private toVehicleType(row: Row): VehicleType {
    return {
      id: String(row.id),
      code: row.code as VehicleType['code'],
      name: String(row.name),
      tagline: toText(row.tagline),
      description: toText(row.description),
      iconKey: String(row.icon_key),
      seatCapacity: toInt(row.seat_capacity),
      displayOrder: toInt(row.display_order),
      isActive: toBool(row.is_active),
    };
  }

  private toVehicle(row: Row): Vehicle {
    return {
      id: String(row.id),
      driverId: String(row.driver_id),
      vehicleTypeId: String(row.vehicle_type_id),
      registrationNumber: String(row.registration_number),
      make: toText(row.make),
      model: toText(row.model),
      colour: toText(row.colour),
      manufactureYear: row.manufacture_year === null ? null : toInt(row.manufacture_year),
      rcNumber: toText(row.rc_number),
      rcExpiry: toIsoDate(row.rc_expiry),
      insurancePolicyNumber: toText(row.insurance_policy_number),
      insuranceExpiry: toIsoDate(row.insurance_expiry),
      permitNumber: toText(row.permit_number),
      permitExpiry: toIsoDate(row.permit_expiry),
      fitnessExpiry: toIsoDate(row.fitness_expiry),
      pucExpiry: toIsoDate(row.puc_expiry),
      status: row.status as Vehicle['status'],
      createdAt: toIsoRequired(row.created_at),
      updatedAt: toIsoRequired(row.updated_at),
    };
  }

  private toVehicleWithType(row: Row): VehicleWithType {
    return {
      ...this.toVehicle(row),
      vehicleType: this.toVehicleType(row.vehicle_type as Row),
    };
  }
}
