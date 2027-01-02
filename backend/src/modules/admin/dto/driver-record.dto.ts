import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MAX_SUSPENSION_REASON_LENGTH,
  MIN_SUSPENSION_REASON_LENGTH,
  VEHICLE_REGISTRATION_PATTERN,
} from '@sawaari/shared';

/**
 * Creating, editing and suspending a driver (OPS-06).
 *
 * Kept out of admin.dto.ts because these are the console's only write shapes
 * that touch a person's own details — name, phone, address, bank — and they
 * deserve to be read in one place.
 *
 * A note on blanks: an optional field left out means "leave it alone", and
 * sending `null` means "clear it". That distinction is why nothing here uses
 * a default value. Without it a form that does not render the bank section
 * would silently delete somebody's payout details the first time an operator
 * corrected a spelling.
 */

/** E.164 for an Indian mobile, the same shape users_phone_format_chk enforces. */
const PHONE_PATTERN = /^\+91[6-9]\d{9}$/;

/** Trim, then turn an empty string into null so a cleared field really clears. */
const blankToNull = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export class VehicleDto {
  @ApiProperty({ format: 'uuid', description: 'From GET /admin/vehicle-types.' })
  @IsUUID()
  vehicleTypeId!: string;

  @ApiProperty({
    example: 'BR01PA1234',
    description:
      'Checked against the same pattern as the schema’s vehicles_regno_format_chk, with ' +
      'spaces removed and upper-cased — so a plate the database would refuse is refused here.',
  })
  @IsString()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\s/g, '').toUpperCase() : value,
  )
  @Matches(VEHICLE_REGISTRATION_PATTERN, {
    message: 'registrationNumber must look like BR01PA1234',
  })
  registrationNumber!: string;

  @ApiPropertyOptional({ example: 'Bajaj' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(60)
  make?: string | null;

  @ApiPropertyOptional({ example: 'RE Compact' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(60)
  model?: string | null;

  @ApiPropertyOptional({ example: 'Yellow' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(40)
  colour?: string | null;

  @ApiPropertyOptional({ example: 2021, minimum: 1990, maximum: 2100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1990)
  @Max(2100)
  manufactureYear?: number | null;

  @ApiPropertyOptional({ example: 'RC-BR01-884512' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(30)
  rcNumber?: string | null;

  @ApiPropertyOptional({ example: '2029-03-31', format: 'date' })
  @IsOptional()
  @IsISO8601()
  rcExpiry?: string | null;

  @ApiPropertyOptional({ example: 'POL-99213344' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(40)
  insurancePolicyNumber?: string | null;

  @ApiPropertyOptional({ example: '2027-06-30', format: 'date' })
  @IsOptional()
  @IsISO8601()
  insuranceExpiry?: string | null;

  @ApiPropertyOptional({ example: 'PRM-BR-55120' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(40)
  permitNumber?: string | null;

  @ApiPropertyOptional({ example: '2028-01-15', format: 'date' })
  @IsOptional()
  @IsISO8601()
  permitExpiry?: string | null;

  @ApiPropertyOptional({ example: '2028-09-30', format: 'date' })
  @IsOptional()
  @IsISO8601()
  fitnessExpiry?: string | null;

  @ApiPropertyOptional({ example: '2027-04-30', format: 'date' })
  @IsOptional()
  @IsISO8601()
  pucExpiry?: string | null;
}

export class CreateDriverDto {
  @ApiProperty({ example: 'Santosh Mahto' })
  @IsString()
  @Length(2, 120)
  fullName!: string;

  @ApiProperty({ example: '+919431012345' })
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value))
  @Matches(PHONE_PATTERN, { message: 'phone must be an Indian mobile in +91XXXXXXXXXX form' })
  phone!: string;

  @ApiPropertyOptional({ example: 'santosh.mahto@example.in' })
  @IsOptional()
  @Transform(blankToNull)
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(160)
  email?: string | null;

  @ApiProperty({ example: 'Patna' })
  @IsString()
  @Length(2, 80)
  city!: string;

  @ApiPropertyOptional({ example: 'Patna' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(80)
  district?: string | null;

  @ApiPropertyOptional({ example: 'Bihar', default: 'Bihar' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(80)
  state?: string | null;

  @ApiPropertyOptional({ example: '800001' })
  @IsOptional()
  @Transform(blankToNull)
  @Matches(/^[1-9][0-9]{5}$/, { message: 'pincode must be six digits' })
  pincode?: string | null;

  @ApiPropertyOptional({ example: 'Ward 12, Kankarbagh' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(400)
  addressLine?: string | null;

  @ApiPropertyOptional({ example: '1992-07-14', format: 'date' })
  @IsOptional()
  @IsISO8601()
  dateOfBirth?: string | null;

  @ApiProperty({ example: 'BR0120210012345' })
  @IsString()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\s/g, '').toUpperCase() : value,
  )
  @Length(6, 24)
  licenseNumber!: string;

  @ApiProperty({ example: '2030-05-31', format: 'date' })
  @IsISO8601()
  licenseExpiry!: string;

  @ApiPropertyOptional({
    example: '4321',
    description: 'Only the last four digits of an Aadhaar are ever stored.',
  })
  @IsOptional()
  @Transform(blankToNull)
  @Matches(/^[0-9]{4}$/, { message: 'aadhaarLast4 must be exactly four digits' })
  aadhaarLast4?: string | null;

  @ApiPropertyOptional({ example: 'santosh@upi' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(80)
  upiId?: string | null;

  @ApiPropertyOptional({ example: 'Santosh Mahto' })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(120)
  bankAccountName?: string | null;

  @ApiPropertyOptional({ example: '7788' })
  @IsOptional()
  @Transform(blankToNull)
  @Matches(/^[0-9]{4}$/, { message: 'bankAccountLast4 must be exactly four digits' })
  bankAccountLast4?: string | null;

  @ApiPropertyOptional({ example: 'SBIN0000123' })
  @IsOptional()
  @Transform(blankToNull)
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/, { message: 'bankIfsc must be a valid IFSC code' })
  bankIfsc?: string | null;

  @ApiProperty({
    type: VehicleDto,
    description:
      'The first vehicle, required. A driver with nothing to drive cannot be verified or ' +
      'dispatched, so half an onboarding is not worth having.',
  })
  @ValidateNested()
  @Type(() => VehicleDto)
  vehicle!: VehicleDto;
}

/**
 * Editing. Every field optional; only what is sent moves.
 *
 * Deliberately absent: verificationStatus, availability, ratings, trip counts
 * and earnings. The first two have endpoints of their own so they carry a
 * reason and an operator; the rest are written by the schema's triggers, and
 * typing over them would make the books wrong.
 */
export class UpdateDriverDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(2, 120)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value))
  @Matches(PHONE_PATTERN, { message: 'phone must be an Indian mobile in +91XXXXXXXXXX form' })
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToNull)
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(160)
  email?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(2, 80)
  city?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(80)
  district?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(2, 80)
  state?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToNull)
  @Matches(/^[1-9][0-9]{5}$/, { message: 'pincode must be six digits' })
  pincode?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(400)
  addressLine?: string | null;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @IsISO8601()
  dateOfBirth?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\s/g, '').toUpperCase() : value,
  )
  @IsString()
  @Length(6, 24)
  licenseNumber?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @IsISO8601()
  licenseExpiry?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToNull)
  @Matches(/^[0-9]{4}$/, { message: 'aadhaarLast4 must be exactly four digits' })
  aadhaarLast4?: string | null;

  @ApiPropertyOptional({
    description: 'Ticked once somebody has matched the last four digits against the card.',
  })
  @IsOptional()
  @IsBoolean()
  aadhaarVerified?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(80)
  upiId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(120)
  bankAccountName?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToNull)
  @Matches(/^[0-9]{4}$/, { message: 'bankAccountLast4 must be exactly four digits' })
  bankAccountLast4?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(blankToNull)
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/, { message: 'bankIfsc must be a valid IFSC code' })
  bankIfsc?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Which of this driver’s vehicles they are out working in. Must be one of theirs and ' +
      'active — fn_drivers_validate refuses anything else.',
  })
  @IsOptional()
  @IsUUID()
  activeVehicleId?: string | null;
}

export class SuspendDriverDto {
  @ApiProperty({
    example: 'Three rider complaints about refusing the metered fare in one week.',
    description:
      'Kept permanently and read back long afterwards. At least ' +
      `${MIN_SUSPENSION_REASON_LENGTH} characters, the same floor fn_drivers_validate applies.`,
  })
  @IsString()
  @Length(MIN_SUSPENSION_REASON_LENGTH, MAX_SUSPENSION_REASON_LENGTH)
  reason!: string;
}

/** Editing a vehicle: every field optional, same blank-clears rule. */
export class UpdateVehicleDto extends VehicleDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  declare vehicleTypeId: string;

  @ApiPropertyOptional({ example: 'BR01PA1234' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\s/g, '').toUpperCase() : value,
  )
  @Matches(VEHICLE_REGISTRATION_PATTERN, {
    message: 'registrationNumber must look like BR01PA1234',
  })
  declare registrationNumber: string;
}
