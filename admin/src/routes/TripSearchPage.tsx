import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { TRIP_STATUS, formatInr } from '@sawaari/shared';
import type { AdminTripQuery, TripStatus } from '@sawaari/shared';
import { useLiveTrips, useTripSearch } from '../hooks/useTrips';
import { StatusPill, statusLabel } from '../components/StatusPill';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { formatDateTime } from '../lib/time';
import './trip-search.css';

const PAGE_SIZE = 25;

/**
 * "A rider is on the phone about a trip from yesterday."
 *
 * The search box matches trip code, either party's name or phone, and the
 * number plate, because those are the five things a caller can actually tell
 * you. The city list comes from the live board so a scoped operator's filter
 * matches what the API will let them read.
 */
export function TripSearchPage(): JSX.Element {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<TripStatus | ''>('');
  const [city, setCity] = useState('');
  const [page, setPage] = useState(1);

  const cities = useLiveTrips().data?.cities ?? [];

  const query = useMemo<AdminTripQuery>(
    () => ({
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(status ? { status } : {}),
      ...(city ? { cities: [city] } : {}),
      page,
      pageSize: PAGE_SIZE,
    }),
    [search, status, city, page],
  );

  const { data, isPending, isFetching, error, refetch } = useTripSearch(query);

  const resetTo = (apply: () => void): void => {
    apply();
    setPage(1);
  };

  return (
    <div className="search">
      <header>
        <h1 className="page-title">Trip search</h1>
        <p className="page-subtitle">
          Find a trip by code, name, phone number or number plate — any status, any date.
        </p>
      </header>

      <div className="card">
        <div className="card-body search__filters">
          <div className="field search__field--grow">
            <label htmlFor="search">Search</label>
            <input
              id="search"
              className="input"
              type="search"
              placeholder="SWR-PAT001, Rahul, +9194310…, BR01PA1234"
              value={search}
              onChange={(event) => resetTo(() => setSearch(event.target.value))}
            />
          </div>

          <div className="field">
            <label htmlFor="status">Status</label>
            <select
              id="status"
              className="select"
              value={status}
              onChange={(event) => resetTo(() => setStatus(event.target.value as TripStatus | ''))}
            >
              <option value="">Any status</option>
              {TRIP_STATUS.map((value) => (
                <option key={value} value={value}>
                  {statusLabel(value)}
                </option>
              ))}
            </select>
          </div>

          {cities.length > 1 ? (
            <div className="field">
              <label htmlFor="search-city">City</label>
              <select
                id="search-city"
                className="select"
                value={city}
                onChange={(event) => resetTo(() => setCity(event.target.value))}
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
        </div>

        {isPending && !data ? (
          <LoadingState label="Searching" />
        ) : error && !data ? (
          <ErrorState
            error={error}
            onRetry={() => {
              void refetch();
            }}
          />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title="No trips match"
            detail="Try a shorter search — part of a phone number or a trip code is usually enough."
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Trip</th>
                    <th scope="col">Requested</th>
                    <th scope="col">Status</th>
                    <th scope="col">Rider</th>
                    <th scope="col">Driver</th>
                    <th scope="col" className="numeric">
                      Distance
                    </th>
                    <th scope="col" className="numeric">
                      Fare
                    </th>
                    <th scope="col">Payment</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((trip) => (
                    <tr key={trip.id}>
                      <td>
                        {/* The code is the handle an operator has from a rider
                            on the phone, so it is the thing that opens the
                            trip rather than a separate "view" column. */}
                        <Link className="mono" to={`/trips/${trip.id}`}>
                          {trip.tripCode}
                        </Link>
                        <div className="cell-sub">{trip.city}</div>
                      </td>
                      <td>{formatDateTime(trip.requestedAt)}</td>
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
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="numeric">
                        {trip.distanceKm > 0
                          ? `${trip.distanceKm.toFixed(1)} km`
                          : `~${trip.estimatedDistanceKm.toFixed(1)} km`}
                      </td>
                      <td className="numeric">
                        {trip.status === 'completed' ? (
                          <>
                            {formatInr(trip.totalFare)}
                            <div className="cell-sub">
                              {formatInr(trip.driverEarning)} to driver
                            </div>
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <span className="pill pill--neutral">{trip.paymentMethod}</span>
                        <div className="cell-sub">{trip.paymentStatus}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card-header search__pager">
              <span className="muted">
                {data.total} {data.total === 1 ? 'trip' : 'trips'} · page {data.page} of{' '}
                {data.totalPages}
                {isFetching ? ' · loading' : ''}
              </span>
              <div className="search__pager-buttons">
                <button
                  type="button"
                  className="button button--secondary"
                  disabled={data.page <= 1 || isFetching}
                  onClick={() => setPage((current) => Math.max(current - 1, 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="button button--secondary"
                  disabled={data.page >= data.totalPages || isFetching}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
