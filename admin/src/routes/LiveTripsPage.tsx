import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { AdminTrip } from '@sawaari/shared';
import { useLiveTrips } from '../hooks/useTrips';
import { StatusPill } from '../components/StatusPill';
import { TripMap } from '../components/TripMap';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { formatAge, formatTime, minutesBetween } from '../lib/time';
import { env } from '../config/env';
import './live-trips.css';

/**
 * The screen an operations room leaves open all day.
 *
 * Two jobs: say how many trips are in trouble, and let someone find the one
 * trip a caller is asking about. Everything else is deliberately absent —
 * cancelling and reassigning are OPS-09 and DSP-01, and a button that looks
 * like it works but does not is worse than no button.
 */
export function LiveTripsPage(): JSX.Element {
  const [city, setCity] = useState<string>('');
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const { data, isPending, isFetching, error, refetch, dataUpdatedAt } = useLiveTrips(
    city || undefined,
  );

  if (isPending && !data) return <LoadingState label="Loading the live board" />;
  if (error && !data) {
    return (
      <ErrorState
        error={error}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }
  if (!data) return <LoadingState />;

  const { trips, counts, cities } = data;
  const waitingLongest = longestWait(trips);

  return (
    <div className="live">
      <header className="live__header">
        <div>
          <h1 className="page-title">Live trips</h1>
          <p className="page-subtitle">
            {trips.length === 0
              ? 'Nothing in flight right now'
              : `${trips.length} ${trips.length === 1 ? 'trip' : 'trips'} in flight`}
            {' · updated '}
            {formatTime(new Date(dataUpdatedAt || Date.now()).toISOString())}
            {isFetching ? ' · refreshing' : ''}
          </p>
        </div>

        <div className="live__header-controls">
          {cities.length > 1 ? (
            <div className="field">
              <label htmlFor="city">City</label>
              <select
                id="city"
                className="select"
                value={city}
                onChange={(event) => {
                  setCity(event.target.value);
                  setSelectedTripId(null);
                }}
              >
                <option value="">All cities</option>
                {cities.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <button
            type="button"
            className="button button--secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      <section className="live__counts" aria-label="Live trip counts">
        <Counter
          label="Waiting for a driver"
          value={counts.requested}
          tone={counts.unassigned > 0 ? 'warning' : 'neutral'}
          hint={
            waitingLongest
              ? `Longest wait ${minutesBetween(waitingLongest.requestedAt)} min`
              : undefined
          }
        />
        <Counter label="Driver on the way" value={counts.accepted} tone="info" />
        <Counter label="At pickup" value={counts.arrived} tone="brand" />
        <Counter label="On trip" value={counts.inProgress} tone="success" />
      </section>

      <div className="live__body">
        <div className="card live__table-card">
          <div className="card-header">
            <h2 className="section-title">Trips in flight</h2>
            <span className="muted">Refreshes every {Math.round(env.liveRefreshMs / 1000)}s</span>
          </div>

          {trips.length === 0 ? (
            <EmptyState
              title="No trips in flight"
              detail={
                city
                  ? `Nothing is running in ${city} at the moment.`
                  : 'Nothing is running at the moment.'
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Trip</th>
                    <th scope="col">Status</th>
                    <th scope="col">Rider</th>
                    <th scope="col">Driver</th>
                    <th scope="col">Route</th>
                    <th scope="col">Age</th>
                  </tr>
                </thead>
                <tbody>
                  {trips.map((trip) => (
                    <tr
                      key={trip.id}
                      data-selected={trip.id === selectedTripId}
                      data-clickable="true"
                      onClick={() => setSelectedTripId(trip.id)}
                    >
                      <td>
                        {/* Clicking the row selects the trip on the map, which
                            is what an operator watching the board wants.
                            Opening the full trip is a deliberate act, so it
                            lives on the code and does not also re-select. */}
                        <Link
                          className="mono"
                          to={`/trips/${trip.id}`}
                          onClick={(event) => event.stopPropagation()}
                        >
                          {trip.tripCode}
                        </Link>
                        <div className="cell-sub">{trip.city}</div>
                      </td>
                      <td>
                        <StatusPill status={trip.status} />
                      </td>
                      <td>
                        {trip.rider.fullName}
                        <div className="cell-sub mono">{trip.rider.phone}</div>
                      </td>
                      <td>
                        {trip.driver ? (
                          <>
                            {trip.driver.fullName}
                            <div className="cell-sub mono">
                              {trip.driver.vehicle?.registrationNumber ?? '—'}
                            </div>
                          </>
                        ) : (
                          <span className="pill pill--warning">Unassigned</span>
                        )}
                      </td>
                      <td className="live__route">
                        <span title={trip.pickupAddress}>{trip.pickupAddress}</span>
                        <span className="cell-sub" title={trip.dropAddress}>
                          → {trip.dropAddress}
                        </span>
                        {/* No fare: trg_trips_30_price writes the money
                            columns at completion, and `trips` carries no
                            quoted fare — only ride_requests does. The
                            estimate is therefore distance and time. */}
                        <span className="cell-sub">
                          ~{trip.estimatedDistanceKm.toFixed(1)} km ·{' '}
                          {trip.estimatedDurationMinutes} min
                        </span>
                      </td>
                      <td>
                        {formatAge(trip.requestedAt)}
                        {trip.driverLocationUpdatedAt ? (
                          <div className="cell-sub">
                            GPS {formatAge(trip.driverLocationUpdatedAt)}
                          </div>
                        ) : (
                          <div className="cell-sub">No GPS</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card live__map-card">
          <div className="card-header">
            <h2 className="section-title">Map</h2>
            <span className="muted">
              {selectedTripId
                ? (trips.find((trip) => trip.id === selectedTripId)?.tripCode ?? '')
                : 'Select a row to highlight'}
            </span>
          </div>
          <TripMap trips={trips} selectedTripId={selectedTripId} onSelect={setSelectedTripId} />
        </div>
      </div>
    </div>
  );
}

function Counter({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: number;
  tone: string;
  hint?: string;
}): JSX.Element {
  return (
    <div className={`counter counter--${tone}`}>
      <span className="counter__value">{value}</span>
      <span className="counter__label">{label}</span>
      {hint ? <span className="counter__hint">{hint}</span> : null}
    </div>
  );
}

function longestWait(trips: readonly AdminTrip[]): AdminTrip | null {
  const waiting = trips
    .filter((trip) => trip.status === 'requested')
    .sort((a, b) => Date.parse(a.requestedAt) - Date.parse(b.requestedAt));
  return waiting[0] ?? null;
}
