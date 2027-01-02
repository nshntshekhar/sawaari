/**
 * DI tokens for the repository interfaces.
 *
 * Services inject these tokens, never a concrete class. Which implementation
 * the token resolves to is decided once, in each module's providers, from
 * AppConfig.useMockData.
 */
export const USER_REPOSITORY = 'IUserRepository' as const;
export const DRIVER_REPOSITORY = 'IDriverRepository' as const;
export const VEHICLE_REPOSITORY = 'IVehicleRepository' as const;
export const TRIP_REPOSITORY = 'ITripRepository' as const;
export const RIDE_REQUEST_REPOSITORY = 'IRideRequestRepository' as const;
export const PRICING_REPOSITORY = 'IPricingRepository' as const;
export const WALLET_REPOSITORY = 'IWalletRepository' as const;
export const RATING_REPOSITORY = 'IRatingRepository' as const;
export const PAYMENT_REPOSITORY = 'IPaymentRepository' as const;
export const ADMIN_REPOSITORY = 'IAdminRepository' as const;
export const OFFER_REPOSITORY = 'IOfferRepository' as const;
export const SOS_REPOSITORY = 'ISosRepository' as const;
