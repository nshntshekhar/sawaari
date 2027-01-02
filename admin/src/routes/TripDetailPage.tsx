import { Link, useParams } from 'react-router-dom';
import { formatInr, isLiveTripStatus } from '@sawaari/shared';
import type { AdminTrip, AdminTripOffer, TripStatusHistoryEntry } from '@sawaari/shared';
import { useTrip, useTripHistory, useTripLocations, useTripOffers } from '../hooks/useTrips';
import { StatusPill, statusLabel } from '../components/StatusPill';
import { TripMap } from '../components/TripMap';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { formatAge, formatDateTime, formatIstTime, minutesBetween } from '../lib/time';
import './trip-detail.css';

/**
 * One trip, in full.
 *
 * This is the screen an operator opens when a rider rings up, so it answers the
 * questions a rider actually asks, in the order they ask them: what happened
 * and when, what was charged and why, where the car actually went, and — for a
 * ride nobody took — who was asked.
 *
 * Everything here is read-only. Refunds, fare adjustments and cancellations on
 * a rider's behalf are OPS-09 and need an audit story of their own; a screen
 * that can change money is not a screen to add quietly alongside a map.
 */
export function TripDetailPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();

  const trip = useTrip(id);
  const history = useTripHistory(id);
  const live = trip.data ? isLiveTripStatus(trip.data.status) : false;
  const locations = useTripLocations(id, { live });
  const offers = useTripOffers(id, { live });

  if (trip.isLoading) return <LoadingState label="Loading the trip" />;
  if (trip.isError) return <ErrorState error={trip.error} onRetry={() => void trip.refetch()} />;
  if (!trip.data) {
    return (
      <EmptyState
        title="No such trip"
        detail="It may have been entered with a different code."
        action={<Link to="/trips">Back to trip search</Link>}
      />
    );
  }

  const t = trip.data;

  return (
    <article className="trip-detail">
      <header className="trip-detail__header">
        <div>
          <p className="trip-detail__crumb">
            <Link to="/trips">Trips</Link> <span aria-hidden="true">/</span>{' '}
            <span className="mono">{t.tripCode}</span>
          </p>
          <h1 className="trip-detail__code mono">{t.tripCode}</h1>
          <p className="trip-detail__meta">
            {t.city} · {t.vehicleType.name} · requested {formatDateTime(t.requestedAt)}
            {live ? <> · {formatAge(t.requestedAt)}</> : null}
          </p>
        </div>
        <StatusPill status={t.status} />
      </header>

      {t.status === 'cancelled' ? (
        <p className="trip-detail__notice" role="status">
          <strong>Cancelled</strong>
          {t.cancelledByType ? <> by the {t.cancelledByType}</> : null}
          {t.cancellationReason ? <> — {t.cancellationReason}</> : null}
        </p>
      ) : null}

      <div className="trip-detail__grid">
        <section className="panel" aria-labelledby="route-heading">
          <h2 id="route-heading" className="panel__title">
            Route
          </h2>
          <dl className="keyvals">
            <div>
              <dt>Pickup</dt>
              <dd>{t.pickupAddress}</dd>
            </div>
            <div>
              <dt>Drop</dt>
              <dd>{t.dropAddress}</dd>
            </div>
            {t.actualDropAddress && t.actualDropAddress !== t.dropAddress ? (
              <div>
                <dt>Ended at</dt>
                <dd>{t.actualDropAddress}</dd>
              </div>
            ) : null}
            <div>
              <dt>Distance</dt>
              <dd>
                {t.distanceKm > 0 ? (
                  `${t.distanceKm.toFixed(1)} km`
                ) : (
                  <span className="muted">
                    ~{t.estimatedDistanceKm.toFixed(1)} km estimated
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt>Duration</dt>
              <dd>
                {t.durationMinutes > 0 ? (
                  `${t.durationMinutes} min`
                ) : (
                  <span className="muted">~{t.estimatedDurationMinutes} min estimated</span>
                )}
              </dd>
            </div>
            {t.waitingMinutes > 0 ? (
              <div>
                <dt>Waiting</dt>
                <dd>{t.waitingMinutes} min</dd>
              </div>
            ) : null}
          </dl>
        </section>

        <section className="panel" aria-labelledby="people-heading">
          <h2 id="people-heading" className="panel__title">
            Rider and driver
          </h2>
          <dl className="keyvals">
            <div>
              <dt>Rider</dt>
              <dd>
                {t.rider.fullName}
                <div className="cell-sub mono">{t.rider.phone}</div>
              </dd>
            </div>
            <div>
              <dt>Driver</dt>
              <dd>
                {t.driver ? (
                  <>
                    {t.driver.fullName}
                    <div className="cell-sub mono">{t.driver.phone}</div>
                  </>
                ) : (
                  <span className="muted">Nobody assigned</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Vehicle</dt>
              <dd>
                {t.driver?.vehicle ? (
                  <>
                    <span className="mono">{t.driver.vehicle.registrationNumber}</span>
                    <div className="cell-sub">
                      {t.driver.vehicle.make} {t.driver.vehicle.model} · {t.vehicleType.name}
                    </div>
                  </>
                ) : (
                  <span className="muted">—</span>
                )}
              </dd>
            </div>
            {live && t.driverLocationUpdatedAt ? (
              <div>
                <dt>Last position</dt>
                <dd>{formatAge(t.driverLocationUpdatedAt)}</dd>
              </div>
            ) : null}
          </dl>
        </section>

        <section className="panel panel--map" aria-labelledby="map-heading">
          <h2 id="map-heading" className="panel__title">
            {locations.data && locations.data.length > 1 ? 'Route driven' : 'Route'}
          </h2>
          {/*
            * The driver's current position is live telemetry about the driver,
            * not about this ride. On a finished trip it is wherever they
            * happen to be now — which stretches the map away from the route
            * and invites an operator to read it as part of the journey.
            */}
          <TripMap
            trips={[live ? t : { ...t, driverLocation: null, driverLocationUpdatedAt: null }]}
            selectedTripId={t.id}
            trail={locations.data ?? []}
            fitMaxZoom={16}
          />
          <p className="panel__foot">
            {locations.isLoading ? (
              'Loading the GPS trail…'
            ) : locations.isError ? (
              'The GPS trail could not be loaded.'
            ) : locations.data && locations.data.length > 0 ? (
              <>
                {locations.data.length} recorded position
                {locations.data.length === 1 ? '' : 's'}, {formatIstTime(
                  locations.data[0]?.recordedAt as string,
                )}{' '}
                to {formatIstTime(locations.data[locations.data.length - 1]?.recordedAt as string)}.
                The blue line is where the car actually went; the faint line is pickup to drop.
              </>
            ) : (
              'No positions were recorded for this trip, so only pickup and drop are shown.'
            )}
          </p>
        </section>

        <section className="panel" aria-labelledby="fare-heading">
          <h2 id="fare-heading" className="panel__title">
            Fare
          </h2>
          <FareBreakdown trip={t} />
        </section>

        <section className="panel" aria-labelledby="timeline-heading">
          <h2 id="timeline-heading" className="panel__title">
            Timeline
          </h2>
          {history.isLoading ? (
            <LoadingState label="Loading the timeline" />
          ) : history.isError ? (
            <ErrorState error={history.error} onRetry={() => void history.refetch()} />
          ) : (
            <Timeline entries={history.data ?? []} />
          )}
        </section>

        <section className="panel panel--dispatch" aria-labelledby="dispatch-heading">
          <h2 id="dispatch-heading" className="panel__title">
            Dispatch
          </h2>
          {offers.isLoading ? (
            <LoadingState label="Loading the dispatch history" />
          ) : offers.isError ? (
            <ErrorState error={offers.error} onRetry={() => void offers.refetch()} />
          ) : (
            <DispatchHistory offers={offers.data ?? []} trip={t} />
          )}
        </section>
      </div>
    </article>
  );
}

/**
 * The fare, line by line, ending in who got what.
 *
 * A trip is priced by the database when it completes, so an unfinished trip
 * has zeroes in every money column rather than a partial fare. Showing those
 * zeroes as "₹0.00" would read as a free ride, which is why this says plainly
 * that the ride has not been priced yet.
 */
function FareBreakdown({ trip }: { trip: AdminTrip }): JSX.Element {
  if (trip.status !== 'completed') {
    return (
      <>
        <p className="muted">
          Not priced yet. The fare is written when the trip completes, so these columns stay at
          zero until then.
        </p>
        <dl className="keyvals">
          <div>
            <dt>Quoted</dt>
            <dd>
              {trip.estimatedDistanceKm.toFixed(1)} km, {trip.estimatedDurationMinutes} min
              {trip.surgeMultiplier > 1 ? <> · {trip.surgeMultiplier.toFixed(2)}× surge</> : null}
            </dd>
          </div>
          <div>
            <dt>Payment</dt>
            <dd>{trip.paymentMethod}</dd>
          </div>
        </dl>
      </>
    );
  }

  const lines: Array<{ label: string; value: number; muted?: boolean }> = [
    { label: 'Base fare', value: trip.baseFare },
    { label: 'Distance', value: trip.distanceFare },
    { label: 'Time', value: trip.timeFare },
  ];
  if (trip.waitingCharge > 0) lines.push({ label: 'Waiting', value: trip.waitingCharge });
  if (trip.nightSurcharge > 0) lines.push({ label: 'Night surcharge', value: trip.nightSurcharge });
  if (trip.surgeAmount > 0) {
    lines.push({ label: `Surge (${trip.surgeMultiplier.toFixed(2)}×)`, value: trip.surgeAmount });
  }
  if (trip.platformFee > 0) lines.push({ label: 'Platform fee', value: trip.platformFee });
  if (trip.discountAmount > 0) {
    lines.push({ label: 'Promo discount', value: -trip.discountAmount });
  }

  return (
    <>
      <table className="fare">
        <tbody>
          {lines.map((line) => (
            <tr key={line.label}>
              <th scope="row">{line.label}</th>
              <td className="numeric">{formatInr(line.value)}</td>
            </tr>
          ))}
          <tr className="fare__total">
            <th scope="row">Rider paid</th>
            <td className="numeric">{formatInr(trip.totalFare)}</td>
          </tr>
          <tr>
            <th scope="row">
              Commission <span className="muted">({trip.commissionPercent.toFixed(0)}%)</span>
            </th>
            <td className="numeric">−{formatInr(trip.commissionAmount)}</td>
          </tr>
          {trip.gstOnCommission > 0 ? (
            <tr>
              <th scope="row">
                GST on commission <span className="muted">(already inside the commission)</span>
              </th>
              <td className="numeric muted">{formatInr(trip.gstOnCommission)}</td>
            </tr>
          ) : null}
          <tr className="fare__total">
            <th scope="row">Driver earned</th>
            <td className="numeric">{formatInr(trip.driverEarning)}</td>
          </tr>
        </tbody>
      </table>
      <p className="panel__foot">
        Paid by {trip.paymentMethod} · {trip.paymentStatus}
      </p>
    </>
  );
}

/** Every status change, as the database's own triggers recorded it. */
function Timeline({ entries }: { entries: readonly TripStatusHistoryEntry[] }): JSX.Element {
  if (entries.length === 0) {
    return <p className="muted">No status changes recorded.</p>;
  }

  return (
    <ol className="timeline">
      {entries.map((entry, index) => {
        const previous = entries[index - 1];
        return (
          <li key={entry.id} className="timeline__item">
            <span className={`timeline__dot timeline__dot--${entry.toStatus}`} aria-hidden="true" />
            <div>
              <p className="timeline__label">{statusLabel(entry.toStatus)}</p>
              <p className="timeline__when">
                {formatIstTime(entry.createdAt)}
                <span className="muted"> · by the {entry.changedByType}</span>
                {previous ? (
                  <span className="muted">
                    {' '}
                    · {minutesBetween(previous.createdAt, entry.createdAt)} min after the last
                  </span>
                ) : null}
              </p>
              {entry.note ? <p className="timeline__note">{entry.note}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/*
 * Reusing the shared pill modifiers rather than inventing offer-specific ones:
 * an operator reads colour before text, and green-means-good is already
 * established by StatusPill everywhere else in the console.
 */
const OFFER_PRESENTATION: Record<
  AdminTripOffer['status'],
  { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' }
> = {
  offered: { label: 'Waiting for an answer', tone: 'warning' },
  accepted: { label: 'Took the ride', tone: 'success' },
  declined: { label: 'Declined', tone: 'danger' },
  expired: { label: 'No answer', tone: 'neutral' },
  superseded: { label: 'Closed — somebody else took it', tone: 'neutral' },
};

/**
 * Who was asked, and what they said.
 *
 * The question this answers is the one an operator asks about a ride that is
 * still waiting: has anybody actually been offered it? An empty panel would
 * read as "no", so the empty state says which of the two reasons applies.
 */
function DispatchHistory({
  offers,
  trip,
}: {
  offers: readonly AdminTripOffer[];
  trip: AdminTrip;
}): JSX.Element {
  if (offers.length === 0) {
    return (
      <p className="muted">
        {trip.driverId
          ? 'No dispatch record. This driver was assigned directly rather than through an offer — either before dispatch existed, or by an operator.'
          : 'Nobody has been offered this ride yet.'}
      </p>
    );
  }

  const waves = [...new Set(offers.map((offer) => offer.wave))].sort((a, b) => a - b);

  return (
    <>
      <div className="table-wrap">
        <table className="table table--compact">
          <thead>
            <tr>
              <th scope="col">Wave</th>
              <th scope="col">Driver</th>
              <th scope="col" className="numeric">
                Distance
              </th>
              <th scope="col">Offered</th>
              <th scope="col">Answer</th>
            </tr>
          </thead>
          <tbody>
            {offers.map((offer) => (
              <tr key={offer.id}>
                <td className="numeric">{offer.wave}</td>
                <td>
                  {offer.driverName}
                  <div className="cell-sub mono">{offer.vehicleRegistration ?? '—'}</div>
                </td>
                <td className="numeric">{Math.round(offer.distanceMetres)} m</td>
                <td>{formatIstTime(offer.offeredAt)}</td>
                <td>
                  <span className={`pill pill--${OFFER_PRESENTATION[offer.status].tone}`}>
                    {OFFER_PRESENTATION[offer.status].label}
                  </span>
                  {offer.secondsToAnswer !== null ? (
                    <div className="cell-sub">after {offer.secondsToAnswer}s</div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="panel__foot">
        {offers.length} offer{offers.length === 1 ? '' : 's'} across {waves.length} wave
        {waves.length === 1 ? '' : 's'}
        {trip.driverId ? '.' : ' — still nobody assigned.'}
      </p>
    </>
  );
}
