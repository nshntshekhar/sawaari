import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import {
  DEFAULT_SEARCH_RADIUS_METRES,
  JwtPayload,
  Paginated,
  RIDE_REQUEST_TTL_SECONDS,
  RideRequest,
  Trip,
  TripDetails,
  TripQuery,
  TripStatusHistoryEntry,
  Uuid,
} from '@sawaari/shared';
import {
  DRIVER_REPOSITORY,
  RIDE_REQUEST_REPOSITORY,
  OFFER_REPOSITORY,
  TRIP_REPOSITORY,
} from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import { DispatchService } from '../dispatch/dispatch.service';
import {
  IDriverRepository,
  IOfferRepository,
  IRideRequestRepository,
  ITripRepository,
} from '../../common/interfaces';
import { PricingService } from '../pricing/pricing.service';
import { BookRideDto, CompleteTripDto } from './dto/trip.dto';

/**
 * The trip lifecycle, as the app drives it.
 *
 * The service enforces who may do what; the rules about what a trip may become
 * live one layer down, in the repository — in Postgres because triggers say so,
 * in the mock because it reproduces them.
 */
@Injectable()
export class TripsService {
  private readonly logger = new Logger(TripsService.name);

  constructor(
    @Inject(TRIP_REPOSITORY) private readonly trips: ITripRepository,
    @Inject(RIDE_REQUEST_REPOSITORY) private readonly rideRequests: IRideRequestRepository,
    @Inject(DRIVER_REPOSITORY) private readonly drivers: IDriverRepository,
    @Inject(OFFER_REPOSITORY) private readonly offers: IOfferRepository,
    @Inject(forwardRef(() => DispatchService)) private readonly dispatch: DispatchService,
    private readonly pricing: PricingService,
  ) {}

  // -- rider ---------------------------------------------------------------

  /**
   * Home -> Searching. Opens a ride request for dispatch and a trip in
   * 'requested', which is what the Searching screen polls.
   */
  async bookRide(riderId: Uuid, dto: BookRideDto): Promise<{ trip: Trip; rideRequest: RideRequest }> {
    const existing = await this.trips.findActiveForRider(riderId);
    if (existing) throw DomainError.riderBusy(riderId, existing.tripCode);

    const estimate = await this.pricing.estimateRide({
      city: dto.city,
      pickupLocation: dto.pickupLocation,
      dropLocation: dto.dropLocation,
      promoCodeId: dto.promoCodeId,
    });

    const quote = estimate.quotes.find((candidate) => candidate.vehicleTypeId === dto.vehicleTypeId);
    if (!quote) throw DomainError.noFareRule(dto.city, dto.vehicleTypeId);

    const nearby = await this.drivers.findNearby(
      dto.pickupLocation,
      dto.vehicleTypeId,
      DEFAULT_SEARCH_RADIUS_METRES,
      10,
    );

    const rideRequest = await this.rideRequests.create({
      riderId,
      vehicleTypeId: dto.vehicleTypeId,
      city: dto.city,
      pickupAddress: dto.pickupAddress,
      pickupLocation: dto.pickupLocation,
      dropAddress: dto.dropAddress,
      dropLocation: dto.dropLocation,
      estimatedDistanceKm: estimate.distanceKm,
      estimatedDurationMinutes: estimate.durationMinutes,
      estimatedFare: quote.fare.totalFare,
      surgeMultiplier: quote.surgeMultiplier,
      paymentMethod: dto.paymentMethod,
      promoCodeId: dto.promoCodeId ?? null,
      searchRadiusMetres: DEFAULT_SEARCH_RADIUS_METRES,
      driversNotified: nearby.length,
      // The dispatcher counts its own attempts, via incrementDispatch. Starting
      // at 1 here would mean every ride had already used an attempt before
      // anyone was asked.
      dispatchAttempts: 0,
      cancellationReason: null,
      expiresAt: new Date(Date.now() + RIDE_REQUEST_TTL_SECONDS * 1000).toISOString(),
    });

    const trip = await this.trips.create({
      riderId,
      rideRequestId: rideRequest.id,
      vehicleTypeId: dto.vehicleTypeId,
      city: dto.city,
      pickupAddress: dto.pickupAddress,
      pickupLocation: dto.pickupLocation,
      dropAddress: dto.dropAddress,
      dropLocation: dto.dropLocation,
      paymentMethod: dto.paymentMethod,
      promoCodeId: dto.promoCodeId ?? null,
      estimatedDistanceKm: estimate.distanceKm,
      estimatedDurationMinutes: estimate.durationMinutes,
      surgeMultiplier: quote.surgeMultiplier,
    });

    // Hand it straight to dispatch. Before DSP-01 the trip simply sat in
    // 'requested' and waited for a driver to stumble across it.
    const dispatched = await this.dispatch.dispatch(trip.id);

    this.logger.log(
      {
        tripCode: trip.tripCode,
        riderId,
        inRange: nearby.length,
        offered: dispatched.offers.length,
        outcome: dispatched.outcome,
      },
      'Ride requested',
    );
    return { trip, rideRequest };
  }

  async activeForRider(riderId: Uuid): Promise<TripDetails | null> {
    const trip = await this.trips.findActiveForRider(riderId);
    return trip ? this.trips.findDetails(trip.id) : null;
  }

  async activeForDriver(driverId: Uuid): Promise<TripDetails | null> {
    const trip = await this.trips.findActiveForDriver(driverId);
    return trip ? this.trips.findDetails(trip.id) : null;
  }

  // -- driver --------------------------------------------------------------

  /**
   * Accept a trip directly, rather than through the offer card.
   *
   * Since DSP-01 a dispatched ride belongs to whoever was offered it, so this
   * refuses a driver who holds no open offer for the trip. A trip with no
   * offers at all — one an operator created by hand, or the demo flow — still
   * works as before. That exception is transitional: once every trip comes
   * through dispatch it should go, and this endpoint with it, leaving
   * POST /driver/offers/:id/accept as the only way in.
   */
  async accept(tripId: Uuid, driverId: Uuid, vehicleId: Uuid): Promise<Trip> {
    const driver = await this.drivers.findById(driverId);
    if (!driver) throw DomainError.notFound('Driver', driverId);
    if (driver.verificationStatus !== 'verified') {
      throw DomainError.forbidden('Your documents are still being verified');
    }

    const offers = await this.offers.findForTrip(tripId);
    if (offers.length > 0) {
      const mine = offers.find(
        (offer) =>
          offer.driverId === driverId &&
          offer.status === 'offered' &&
          Date.parse(offer.expiresAt) > Date.now(),
      );
      if (!mine) {
        throw DomainError.forbidden(
          'This ride was not offered to you, or your offer has lapsed.',
        );
      }
      // Go through dispatch so the race and the other offers are handled once.
      return this.dispatch.acceptOffer(mine.id, driverId);
    }

    return this.trips.accept(tripId, { driverId, vehicleId });
  }

  async markArrived(tripId: Uuid, driverId: Uuid): Promise<Trip> {
    await this.assertDriverOwnsTrip(tripId, driverId);
    return this.trips.markArrived(tripId);
  }

  /** The OTP keypad on the driver Active Trip screen. */
  async start(tripId: Uuid, driverId: Uuid, otp: string): Promise<Trip> {
    await this.assertDriverOwnsTrip(tripId, driverId);
    return this.trips.verifyOtpAndStart(tripId, otp);
  }

  async complete(tripId: Uuid, driverId: Uuid, dto: CompleteTripDto): Promise<Trip> {
    await this.assertDriverOwnsTrip(tripId, driverId);
    const trip = await this.trips.complete(tripId, dto);
    this.logger.log(
      {
        tripCode: trip.tripCode,
        totalFare: trip.totalFare,
        commission: trip.commissionAmount,
        driverEarning: trip.driverEarning,
      },
      'Trip completed',
    );
    return trip;
  }

  // -- both sides ----------------------------------------------------------

  async cancel(tripId: Uuid, caller: JwtPayload, reason?: string): Promise<Trip> {
    const trip = await this.findOne(tripId);

    const isRider = caller.role === 'rider' && trip.riderId === caller.sub;
    const isDriver = caller.role === 'driver' && trip.driverId === caller.driverId;
    if (!isRider && !isDriver && caller.role !== 'admin') {
      throw DomainError.forbidden('You cannot cancel this trip');
    }

    const cancelledByType = caller.role === 'admin' ? 'admin' : isRider ? 'rider' : 'driver';
    return this.trips.cancel(tripId, {
      cancelledByType,
      cancelledById: isDriver ? (caller.driverId as Uuid) : caller.sub,
      reason: reason ?? null,
    });
  }

  async findOne(id: Uuid): Promise<Trip> {
    const trip = await this.trips.findById(id);
    if (!trip) throw DomainError.notFound('Trip', id);
    return trip;
  }

  async findDetails(id: Uuid, caller: JwtPayload): Promise<TripDetails> {
    const trip = await this.trips.findDetails(id);
    if (!trip) throw DomainError.notFound('Trip', id);
    this.assertCanRead(trip, caller);
    return this.redactOtp(trip, caller);
  }

  async history(id: Uuid): Promise<TripStatusHistoryEntry[]> {
    await this.findOne(id);
    return this.trips.findStatusHistory(id);
  }

  async findMany(query: TripQuery): Promise<Paginated<Trip>> {
    return this.trips.findMany(query);
  }

  // -- internals -----------------------------------------------------------

  private async assertDriverOwnsTrip(tripId: Uuid, driverId: Uuid): Promise<Trip> {
    const trip = await this.findOne(tripId);
    if (trip.driverId !== driverId) {
      throw DomainError.forbidden('This trip is assigned to another driver');
    }
    return trip;
  }

  private assertCanRead(trip: TripDetails, caller: JwtPayload): void {
    if (caller.role === 'admin') return;
    if (caller.role === 'rider' && trip.riderId === caller.sub) return;
    if (caller.role === 'driver' && trip.driverId === caller.driverId) return;
    throw DomainError.forbidden('You cannot read this trip');
  }

  /**
   * The start OTP belongs to the rider. A driver who could read it from the
   * API would not need to ask for it, which defeats the point of having it.
   */
  private redactOtp(trip: TripDetails, caller: JwtPayload): TripDetails {
    if (caller.role === 'rider' && trip.riderId === caller.sub) return trip;
    return { ...trip, otp: '' };
  }
}
