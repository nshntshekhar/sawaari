import type { AdminDocument } from './types/admin';
import type { Driver } from './types/driver';
import type { Vehicle, VehicleType } from './types/vehicle';
import { documentStatus } from './types/admin';

/**
 * The documents an operator checks before a driver may carry anyone.
 *
 * In shared/ because the API builds this list and the console renders it, and
 * a difference between the two would be a difference an operator sees. The
 * console's mock services call it directly; the API's repositories call it
 * before handing a driver back.
 *
 * What the schema actually stores is numbers and expiry dates:
 * `drivers.license_photo_url` is the only image column anywhere, and
 * `vehicles` has none. So "reviewing a document" today means checking a
 * reference and whether its date has passed. Image review needs a documents
 * table and somewhere to put the files — MOB-04, and a migration.
 */
export function buildDocuments(
  driver: Driver,
  vehicles: readonly Vehicle[],
  vehicleTypes: readonly VehicleType[],
  at: Date = new Date(),
): AdminDocument[] {
  const documents: AdminDocument[] = [
    document('Driving licence', driver.licenseNumber, driver.licenseExpiry, at, true),
  ];

  // Aadhaar has no expiry; what matters is whether it was checked at all.
  documents.push({
    label: 'Aadhaar (last four)',
    required: true,
    reference: driver.aadhaarLast4,
    expiry: null,
    // 'expiring' is the nearest thing to "captured but not checked yet": worth
    // an operator's attention, not a reason to refuse on its own.
    status: driver.aadhaarLast4 ? (driver.aadhaarVerified ? 'valid' : 'expiring') : 'missing',
    statusLabel: driver.aadhaarLast4 && !driver.aadhaarVerified ? 'Not checked' : undefined,
    daysToExpiry: null,
    photoUrl: null,
  });

  for (const vehicle of vehicles) {
    const typeName =
      vehicleTypes.find((type) => type.id === vehicle.vehicleTypeId)?.name ?? 'Vehicle';
    const plate = vehicle.registrationNumber;
    const label = (what: string): string => `${what} — ${plate} (${typeName})`;

    documents.push(
      document(label('Registration certificate'), vehicle.rcNumber, vehicle.rcExpiry, at, true),
      document(
        label('Insurance'),
        vehicle.insurancePolicyNumber,
        vehicle.insuranceExpiry,
        at,
        true,
      ),
      // A contract-carriage permit is required of autos and cabs and not of
      // two-wheelers, and the schema makes the column nullable accordingly.
      // Flagging a bike for having none would be wrong, so its absence is
      // reported rather than treated as a failure.
      document(label('Permit'), vehicle.permitNumber, vehicle.permitExpiry, at, false),
      document(label('Fitness certificate'), null, vehicle.fitnessExpiry, at, true),
      document(label('Pollution certificate'), null, vehicle.pucExpiry, at, true),
    );
  }

  return documents;
}

function document(
  label: string,
  reference: string | null,
  expiry: string | null,
  at: Date,
  required: boolean,
  photoUrl: string | null = null,
): AdminDocument {
  const { status, daysToExpiry } = documentStatus(expiry, reference ?? expiry, at, required);
  return { label, required, reference, expiry, status, daysToExpiry, photoUrl };
}
