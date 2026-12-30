import { SetMetadata } from '@nestjs/common';

export const AUTH_RATE_LIMITED_KEY = 'sawaari:auth-rate-limited';

/**
 * Opts a route into the tighter `auth` rate-limit bucket — the one sized for
 * endpoints that send an SMS or accept a password.
 *
 * It has to be opt-in. A named throttler registered in ThrottlerModule applies
 * to *every* route unless something skips it, so simply configuring an `auth`
 * bucket alongside the global one caps the whole API at the auth limit. The
 * live trip board, which re-fetches every ten seconds, would start getting
 * 429s inside a minute. AppModule's `skipIf` reads this marker and lets the
 * bucket apply only where it is wanted.
 */
export const AuthRateLimited = (): MethodDecorator & ClassDecorator =>
  SetMetadata(AUTH_RATE_LIMITED_KEY, true);
