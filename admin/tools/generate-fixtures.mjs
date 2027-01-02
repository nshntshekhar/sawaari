/**
 * Builds the console's mock fixtures from the backend's.
 *
 * The chain is: database/schema.sql + reference_data.sql + demo_data.sql -> a live Postgres ->
 * backend/tools/generate-fixtures.js -> backend/src/fixtures/*.json -> this
 * script -> admin/src/services/mock/fixtures/*.json.
 *
 * Nothing in that chain is hand-written, which is the only reason the mock
 * console and the real one can be trusted to show the same ₹90 trip.
 *
 * Run after regenerating the backend fixtures:
 *   node admin/tools/generate-fixtures.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FROM = path.join(here, '..', '..', 'backend', 'src', 'fixtures');
const TO = path.join(here, '..', 'src', 'services', 'mock', 'fixtures');

const read = (name) => JSON.parse(fs.readFileSync(path.join(FROM, name), 'utf8'));

const admins = read('admin-users.json');
const users = read('users.json');
const drivers = read('drivers.json');
const vehicles = read('vehicles.json');
const vehicleTypes = read('vehicle-types.json');
const trips = read('trips.json');
const tripLocations = read('trip-locations.json');
const tripOffers = read('trip-offers.json');
const sosAlerts = read('sos-alerts.json');

const byId = (rows) => new Map(rows.map((row) => [row.id, row]));
const userById = byId(users);
const driverById = byId(drivers);
const vehicleById = byId(vehicles);
const vehicleTypeById = byId(vehicleTypes);

/** The same jsonb_build_object shape PostgresTripRepository projects. */
function driverProfile(driverId) {
  const driver = driverById.get(driverId);
  if (!driver) return null;
  const user = userById.get(driver.userId);
  const vehicle = driver.activeVehicleId ? vehicleById.get(driver.activeVehicleId) : null;
  return {
    id: driver.id,
    userId: driver.userId,
    fullName: user?.fullName ?? 'Unknown',
    phone: user?.phone ?? '',
    profilePhotoUrl: user?.profilePhotoUrl ?? null,
    ratingAverage: driver.ratingAverage,
    totalTrips: driver.totalTrips,
    vehicle: vehicle
      ? { ...vehicle, vehicleType: vehicleTypeById.get(vehicle.vehicleTypeId) ?? null }
      : null,
  };
}

const adminTrips = trips.map((trip) => {
  const rider = userById.get(trip.riderId);
  const driver = trip.driverId ? driverById.get(trip.driverId) : null;
  return {
    ...trip,
    rider: {
      id: rider?.id ?? trip.riderId,
      fullName: rider?.fullName ?? 'Unknown',
      phone: rider?.phone ?? '',
      profilePhotoUrl: rider?.profilePhotoUrl ?? null,
      ratingAverage: rider?.ratingAverage ?? 5,
    },
    driver: trip.driverId ? driverProfile(trip.driverId) : null,
    vehicleType: vehicleTypeById.get(trip.vehicleTypeId) ?? null,
    driverLocation: driver?.currentLocation ?? null,
    driverLocationUpdatedAt: driver?.locationUpdatedAt ?? null,
  };
});

fs.mkdirSync(TO, { recursive: true });

const write = (name, rows) => {
  fs.writeFileSync(path.join(TO, name), `${JSON.stringify(rows, null, 2)}\n`);
  console.log(`${name}: ${rows.length}`);
};

/*
 * Drivers go across as the raw rows plus their user and vehicles, NOT as a
 * finished AdminDriver. Document status depends on how far today is from an
 * expiry date, so baking it into a file would freeze it: a licence valid when
 * the fixture was written would still read "valid" two years later. The
 * console computes it at load time with the same buildDocuments the API uses.
 */
const driverApplications = drivers.map((driver) => ({
  driver,
  user: userById.get(driver.userId) ?? null,
  vehicles: vehicles.filter((vehicle) => vehicle.driverId === driver.id),
}));

write('admin-users.json', admins);
write('trips.json', adminTrips);
write('drivers.json', driverApplications);
/*
 * Offers carry the driver's name and plate across, because the API resolves
 * them before the console ever sees an offer. Resolving them here too is what
 * keeps the mock dispatch panel identical to the real one rather than merely
 * similar.
 */
const adminTripOffers = tripOffers.map((offer) => {
  const profile = driverProfile(offer.driverId);
  const secondsToAnswer =
    offer.respondedAt === null
      ? null
      : Math.max(0, Math.round((Date.parse(offer.respondedAt) - Date.parse(offer.offeredAt)) / 1000));
  return {
    ...offer,
    driverName: profile?.fullName ?? 'Unknown driver',
    driverPhone: profile?.phone ?? '',
    vehicleRegistration: profile?.vehicle?.registrationNumber ?? null,
    secondsToAnswer,
  };
});

write('vehicle-types.json', vehicleTypes);
write('trip-locations.json', tripLocations);
write('trip-offers.json', adminTripOffers);

/*
 * Alerts go across hydrated, the same as offers: the API resolves the names,
 * the phone numbers and the ride before the console sees one, so the mock has
 * to hand over the same shape or the inbox would be a screenful of ids.
 */
const tripByIdAll = byId(trips);
const adminSosAlerts = sosAlerts.map((alert) => {
  const trip = alert.tripId ? tripByIdAll.get(alert.tripId) : null;
  const riderUser = (id) => (id ? userById.get(id) ?? null : null);
  const driverUser = (id) => {
    const driver = id ? driverById.get(id) : null;
    return driver ? userById.get(driver.userId) ?? null : null;
  };

  const raisedBy =
    alert.raisedByType === 'rider' ? riderUser(alert.raisedById) : driverUser(alert.raisedById);
  const counterpart =
    alert.raisedByType === 'rider' ? driverUser(trip?.driverId) : riderUser(trip?.riderId);
  const vehicle = trip?.vehicleId ? vehicleById.get(trip.vehicleId) : null;
  const acknowledgedBy = alert.acknowledgedByAdminId
    ? admins.find((a) => a.id === alert.acknowledgedByAdminId) ?? null
    : null;

  const closedAt = alert.resolvedAt ? Date.parse(alert.resolvedAt) : Date.now();

  return {
    ...alert,
    raisedByName: raisedBy?.fullName ?? 'Unknown',
    raisedByPhone: raisedBy?.phone ?? '',
    tripCode: trip?.tripCode ?? null,
    city: trip?.city ?? null,
    tripStatus: trip?.status ?? null,
    counterpartName: counterpart?.fullName ?? null,
    counterpartPhone: counterpart?.phone ?? null,
    vehicleRegistration: vehicle?.registrationNumber ?? null,
    acknowledgedByName: acknowledgedBy?.fullName ?? null,
    secondsOpen: Math.max(0, Math.round((closedAt - Date.parse(alert.createdAt)) / 1000)),
  };
});

write('sos-alerts.json', adminSosAlerts);
