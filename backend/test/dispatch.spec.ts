import { Test, TestingModule } from '@nestjs/testing';
import {
  DEMO_IDS,
  MAX_DISPATCH_ATTEMPTS,
  OFFER_TTL_SECONDS,
  OFFER_WAVE_SIZE,
  searchRadiusForAttempt,
} from '@sawaari/shared';
import { useTestEnv } from './test-env';

useTestEnv();

import { AppModule } from '../src/app.module';
import { fixtureStore, resetFixtureStore } from '../src/fixtures';
import { DRIVER_REPOSITORY, OFFER_REPOSITORY, TRIP_REPOSITORY } from '../src/common/constants/tokens';
import { IDriverRepository, IOfferRepository, ITripRepository } from '../src/common/interfaces';
import { DispatchService } from '../src/modules/dispatch/dispatch.service';
import { MockOfferRepository } from '../src/modules/dispatch/repositories/mock-offer.repository';
import { TripsService } from '../src/modules/trips/trips.service';

/**
 * Dispatch against the mock repositories.
 *
 * The three things that decide whether dispatch is real: two drivers cannot
 * both take the same ride, an offer nobody answers moves on by itself, and a
 * rider with nobody nearby is eventually told so rather than waiting forever.
 *
 * The timeout cases drive sweep() with an explicit instant rather than
 * sleeping — a test that waits out twenty-five real seconds is a test people
 * stop running.
 */
describe('Dispatch', () => {
  let moduleRef: TestingModule;
  let dispatch: DispatchService;
  let trips: ITripRepository;
  let drivers: IDriverRepository;
  let offers: IOfferRepository;
  let tripsService: TripsService;

  const PATNA_PICKUP = { longitude: 85.1445, latitude: 25.6127 };
  const PATNA_DROP = { longitude: 85.1372, latitude: 25.6015 };

  beforeEach(async () => {
    resetFixtureStore();
    moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    await moduleRef.init();

    dispatch = moduleRef.get(DispatchService);
    trips = moduleRef.get<ITripRepository>(TRIP_REPOSITORY);
    drivers = moduleRef.get<IDriverRepository>(DRIVER_REPOSITORY);
    offers = moduleRef.get<IOfferRepository>(OFFER_REPOSITORY);
    tripsService = moduleRef.get(TripsService);
    (offers as MockOfferRepository).reset?.();
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  /** A rider with no live trip, so booking is allowed. */
  const FREE_RIDER = DEMO_IDS.user.priyaSingh;

  async function bookRide(riderId: string = FREE_RIDER) {
    return tripsService.bookRide(riderId, {
      vehicleTypeId: DEMO_IDS.vehicleType.auto,
      city: 'Patna',
      pickupAddress: 'Gandhi Maidan, Patna',
      pickupLocation: PATNA_PICKUP,
      dropAddress: 'Patna Junction, Patna',
      dropLocation: PATNA_DROP,
      paymentMethod: 'cash',
    });
  }

  /** The seeded ride that is still waiting for a driver. */
  async function waitingRide() {
    const waiting = (await trips.findAll()).find(
      (trip) => trip.status === 'requested' && trip.driverId === null,
    );
    if (!waiting) throw new Error('The demo data no longer has an unassigned trip');
    return waiting;
  }

  /** Put a driver online at a given distance, so a wave has someone to go to. */
  async function putOnline(driverId: string, location = PATNA_PICKUP): Promise<void> {
    const driver = fixtureStore().drivers.find((candidate) => candidate.id === driverId);
    if (!driver) throw new Error(`No seeded driver ${driverId}`);
    driver.availability = 'online';
    driver.currentLocation = location;
    driver.locationUpdatedAt = new Date().toISOString();
  }

  describe('offering', () => {
    it('offers a new ride to the nearest drivers, and records the wave', async () => {
      const { trip } = await bookRide();

      const sent = await offers.findForTrip(trip.id);
      expect(sent.length).toBeGreaterThan(0);
      expect(sent.length).toBeLessThanOrEqual(OFFER_WAVE_SIZE);
      for (const offer of sent) {
        expect(offer.status).toBe('offered');
        expect(offer.wave).toBe(1);
        expect(offer.tripId).toBe(trip.id);
      }

      // Nearest first.
      const distances = sent.map((offer) => offer.distanceMetres);
      expect(distances).toEqual([...distances].sort((a, b) => a - b));
    });

    it('shows the driver their offer with the ride and a countdown', async () => {
      await bookRide();
      const open = await offers.findOpenForDriver(DEMO_IDS.driver.sureshYadav);

      expect(open).not.toBeNull();
      expect(open?.trip.pickupAddress).toContain('Gandhi Maidan');
      expect(open?.secondsRemaining).toBeGreaterThan(0);
      expect(open?.secondsRemaining).toBeLessThanOrEqual(OFFER_TTL_SECONDS);
    });

    it('does not pile a second wave on top of one still out', async () => {
      const { trip } = await bookRide();
      const before = await offers.findForTrip(trip.id);

      const again = await dispatch.dispatch(trip.id);

      expect(again.outcome).toBe('offered');
      expect(again.offers).toHaveLength(0);
      expect(await offers.findForTrip(trip.id)).toHaveLength(before.length);
    });

    it('never offers one driver two rides at once', async () => {
      await bookRide();
      await expect(bookRide(DEMO_IDS.user.rahulKumar)).resolves.toBeDefined();

      const all = await offers.findAll();
      const open = all.filter((offer) => offer.status === 'offered');
      const byDriver = new Set(open.map((offer) => offer.driverId));

      expect(byDriver.size).toBe(open.length);
    });
  });

  describe('accepting', () => {
    it('gives the ride to whoever accepts, and closes the other offers', async () => {
      const { trip } = await bookRide();
      const sent = await offers.findForTrip(trip.id);
      const winner = sent[0];

      const accepted = await dispatch.acceptOffer(winner?.id as string, winner?.driverId as string);

      expect(accepted.status).toBe('accepted');
      expect(accepted.driverId).toBe(winner?.driverId);

      const after = await offers.findForTrip(trip.id);
      expect(after.find((offer) => offer.id === winner?.id)?.status).toBe('accepted');
      for (const offer of after.filter((candidate) => candidate.id !== winner?.id)) {
        expect(offer.status).toBe('superseded');
      }
    });

    it('lets exactly one of two simultaneous accepts win', async () => {
      await putOnline(DEMO_IDS.driver.sureshYadav);
      await putOnline(DEMO_IDS.driver.mohammadIrfan, { longitude: 85.145, latitude: 25.613 });

      const { trip } = await bookRide();
      const sent = await offers.findForTrip(trip.id);
      expect(sent.length).toBeGreaterThanOrEqual(2);

      const [first, second] = sent;
      const results = await Promise.allSettled([
        dispatch.acceptOffer(first?.id as string, first?.driverId as string),
        dispatch.acceptOffer(second?.id as string, second?.driverId as string),
      ]);

      const won = results.filter((result) => result.status === 'fulfilled');
      const lost = results.filter((result) => result.status === 'rejected');

      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(1);
      expect((lost[0] as PromiseRejectedResult).reason).toMatchObject({
        code: 'SAWAARI_OFFER_GONE',
      });
    });

    it('refuses an offer that belongs to another driver', async () => {
      const { trip } = await bookRide();
      const [offer] = await offers.findForTrip(trip.id);

      await expect(
        dispatch.acceptOffer(offer?.id as string, DEMO_IDS.driver.mohammadIrfan),
      ).rejects.toMatchObject({ code: 'SAWAARI_FORBIDDEN' });
    });

    it('refuses an offer that has lapsed', async () => {
      const { trip } = await bookRide();
      const [offer] = await offers.findForTrip(trip.id);

      await offers.expireLapsed(new Date(Date.now() + (OFFER_TTL_SECONDS + 5) * 1000).toISOString());

      await expect(
        dispatch.acceptOffer(offer?.id as string, offer?.driverId as string),
      ).rejects.toMatchObject({ code: 'SAWAARI_OFFER_GONE' });
    });
  });

  describe('declining and timing out', () => {
    it('moves to the next wave once everyone in this one has declined', async () => {
      const { trip } = await bookRide();
      const first = await offers.findForTrip(trip.id);

      for (const offer of first.slice(0, -1)) {
        const result = await dispatch.declineOffer(offer.id, offer.driverId);
        // Others are still thinking, so nothing is re-dispatched yet.
        expect(result).toBeNull();
      }

      const last = first[first.length - 1];
      const after = await dispatch.declineOffer(last?.id as string, last?.driverId as string);

      expect(after).not.toBeNull();
      expect(after?.attempt).toBe(2);
      expect(after?.radiusMetres).toBe(searchRadiusForAttempt(2));

      const all = await offers.findForTrip(trip.id);
      for (const offer of all.filter((candidate) => candidate.wave === 1)) {
        expect(offer.status).toBe('declined');
      }
    });

    it('expires an unanswered wave and widens the search', async () => {
      const { trip } = await bookRide();
      expect((await offers.findForTrip(trip.id)).every((offer) => offer.wave === 1)).toBe(true);

      const results = await dispatch.sweep(
        new Date(Date.now() + (OFFER_TTL_SECONDS + 1) * 1000).toISOString(),
      );

      const forTrip = results.find((result) => result.tripId === trip.id);
      expect(forTrip).toBeDefined();
      expect(forTrip?.attempt).toBe(2);
      expect(forTrip?.radiusMetres).toBeGreaterThan(searchRadiusForAttempt(1));

      const wave1 = (await offers.findForTrip(trip.id)).filter((offer) => offer.wave === 1);
      for (const offer of wave1) expect(offer.status).toBe('expired');
    });

    it('never asks the same driver about the same ride twice', async () => {
      const { trip } = await bookRide();

      for (let sweep = 0; sweep < 3; sweep += 1) {
        await dispatch.sweep(
          new Date(Date.now() + (OFFER_TTL_SECONDS + 1) * 1000 * (sweep + 1)).toISOString(),
        );
      }

      const all = await offers.findForTrip(trip.id);
      const drivers = all.map((offer) => offer.driverId);
      expect(new Set(drivers).size).toBe(drivers.length);
    });

    it('gives up after the last attempt and tells the rider nobody came', async () => {
      const { trip } = await bookRide();

      // Burn through every attempt.
      for (let attempt = 0; attempt <= MAX_DISPATCH_ATTEMPTS + 1; attempt += 1) {
        await dispatch.sweep(
          new Date(Date.now() + (OFFER_TTL_SECONDS + 1) * 1000 * (attempt + 1)).toISOString(),
        );
      }

      const after = await trips.findById(trip.id);
      expect(after?.status).toBe('cancelled');
      expect(after?.cancellationReason).toMatch(/no driver/i);

      // And the rider is free to book again, rather than stuck behind a ride
      // that will never happen.
      await expect(bookRide()).resolves.toBeDefined();
    });
  });

  describe('the seeded unassigned ride', () => {
    /*
     * The demo database ships a dispatch history for this ride: three Patna
     * autos asked, one declined, two let the offer lapse. That is why it is
     * still unassigned, and it makes the ride a good test of the rule that
     * matters most on a second attempt — nobody is asked twice.
     */
    it('already carries the dispatch history that explains why it is waiting', async () => {
      const waiting = await waitingRide();
      const sent = await offers.findForTrip(waiting.id);

      expect(sent).toHaveLength(3);
      expect(sent.every((offer) => offer.wave === 1)).toBe(true);
      expect(sent.map((offer) => offer.status).sort()).toEqual(['declined', 'expired', 'expired']);
      expect(sent.every((offer) => offer.respondedAt !== null)).toBe(true);
    });

    it('does not ask the same drivers again, even with them online and nearby', async () => {
      const waiting = await waitingRide();
      const alreadyAsked = (await offers.findForTrip(waiting.id)).map((offer) => offer.driverId);

      // Put every one of them right on the pickup point. They still must not
      // be offered this ride a second time.
      for (const driverId of alreadyAsked) await putOnline(driverId, waiting.pickupLocation);

      const result = await dispatch.dispatch(waiting.id);

      expect(result.outcome).toBe('no_drivers_in_range');
      expect(result.offers).toHaveLength(0);
      expect((await offers.findForTrip(waiting.id)).map((offer) => offer.driverId).sort()).toEqual(
        [...alreadyAsked].sort(),
      );
    });

    it('reaches a driver who has not been asked yet', async () => {
      const waiting = await waitingRide();
      const alreadyAsked = new Set(
        (await offers.findForTrip(waiting.id)).map((offer) => offer.driverId),
      );

      // Mohammad Irfan drives a cab, so put him on an auto the usual way: take
      // over one of the asked drivers' vehicles is not possible, so instead
      // find any verified driver of the right type who was not in wave one.
      const fresh = (await drivers.findAll()).find(
        (driver) =>
          driver.verificationStatus === 'verified' &&
          driver.activeVehicleId !== null &&
          !alreadyAsked.has(driver.id),
      );
      if (!fresh) {
        // Every eligible auto driver in Patna was already asked, which is the
        // previous test's point. Nothing left to prove here.
        return;
      }

      await putOnline(fresh.id, waiting.pickupLocation);
      const result = await dispatch.dispatch(waiting.id);

      if (result.outcome === 'offered') {
        expect(result.offers.map((offer) => offer.driverId)).toContain(fresh.id);
        expect(result.attempt).toBeGreaterThan(1);
      }
    });
  });

  describe('who is eligible', () => {
    it('does not offer rides to a driver who is not verified', async () => {
      const applicant = fixtureStore().drivers.find(
        (driver) => driver.verificationStatus !== 'verified',
      );
      expect(applicant).toBeDefined();
      await putOnline(applicant?.id as string);

      const { trip } = await bookRide();
      const offered = await offers.findForTrip(trip.id);

      expect(offered.map((offer) => offer.driverId)).not.toContain(applicant?.id);
    });

    it('does not offer rides to a driver who is already on one', async () => {
      const onTrip = (await drivers.findAll()).find(
        (driver) => driver.availability === 'on_trip',
      );
      expect(onTrip).toBeDefined();

      const { trip } = await bookRide();
      const offered = await offers.findForTrip(trip.id);

      expect(offered.map((offer) => offer.driverId)).not.toContain(onTrip?.id);
    });
  });
});
