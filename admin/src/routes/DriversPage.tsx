import { useMemo, useState } from 'react';
import { DRIVER_VERIFICATION_STATUS } from '@sawaari/shared';
import type { AdminDriver, AdminDriverQuery, DriverVerificationStatus } from '@sawaari/shared';
import { useDriver, useDriverBoard } from '../hooks/useDrivers';
import { useSession } from '../auth/session-context';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { formatDay } from '../lib/time';
import { DriverRecord } from '../components/DriverRecord';
import { DriverOnboardingForm } from '../components/DriverOnboardingForm';
import './drivers.css';

const PAGE_SIZE = 25;

const STATUS_LABEL: Record<DriverVerificationStatus, string> = {
  pending: 'Applied',
  documents_submitted: 'Ready to review',
  verified: 'Verified',
  rejected: 'Rejected',
  suspended: 'Suspended',
};

const STATUS_TONE: Record<DriverVerificationStatus, string> = {
  pending: 'warning',
  documents_submitted: 'info',
  verified: 'success',
  rejected: 'danger',
  suspended: 'danger',
};

const AVAILABILITY_LABEL: Record<string, string> = {
  offline: 'Offline',
  online: 'Online',
  on_trip: 'On a trip',
};

/**
 * Drivers and vehicles (OPS-06).
 *
 * The fleet on the left, one record on the right — the same shape as the
 * verification queue next door, because an operator moves between the two all
 * day and a second layout to learn is a cost with no return.
 *
 * What it is *for* is different, though. Verification answers one question
 * about a driver once. This is where somebody lives afterwards: their phone
 * number changes, they buy a second auto, they are taken off the road for a
 * fortnight and put back. So the list defaults to everyone rather than to a
 * queue, and search is by name, phone, licence or plate — an operator with a
 * driver on the telephone has a number, not an id.
 */
export function DriversPage(): JSX.Element {
  const { can } = useSession();
  const mayWrite = can('drivers.write');

  const [statuses, setStatuses] = useState<DriverVerificationStatus[]>([]);
  const [city, setCity] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState(false);

  const query = useMemo<AdminDriverQuery>(
    () => ({
      page,
      pageSize: PAGE_SIZE,
      ...(statuses.length > 0 ? { status: statuses } : {}),
      ...(city ? { cities: [city] } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
    }),
    [page, statuses, city, search],
  );

  const board = useDriverBoard(query);
  const drivers = board.data?.drivers ?? [];

  /*
   * The record is fetched by id, not read out of the list.
   *
   * It used to come from the list, and that was wrong in a way only doing it
   * found: suspend somebody while the Verified filter is on and they leave
   * the list, so the record silently swapped to whoever was at the top. An
   * operator who has just taken a driver off the road then sees a different
   * driver's details and reasonably concludes nothing happened.
   */
  const openId = selectedId ?? drivers[0]?.id ?? null;
  const detail = useDriver(openId ?? undefined);
  const selected: AdminDriver | null = detail.data ?? null;

  function toggleStatus(status: DriverVerificationStatus): void {
    setPage(1);
    setStatuses((current) =>
      current.includes(status)
        ? current.filter((candidate) => candidate !== status)
        : [...current, status],
    );
  }

  return (
    <div className="drivers">
      <header className="drivers__header">
        <div>
          <h1 className="page-title">Drivers &amp; vehicles</h1>
          <p className="page-subtitle">
            {board.data
              ? `${board.data.total} ${board.data.total === 1 ? 'driver' : 'drivers'}` +
                `${board.data.counts.suspended > 0 ? `, ${board.data.counts.suspended} suspended` : ''}`
              : 'Loading the fleet…'}
          </p>
        </div>
        {mayWrite ? (
          <button
            type="button"
            className="button"
            onClick={() => {
              setOnboarding(true);
              setSelectedId(null);
            }}
          >
            Add a driver
          </button>
        ) : null}
      </header>

      <div className="drivers__filters card">
        <label className="field">
          <span className="field__label">Search</span>
          <input
            className="input"
            type="search"
            value={search}
            placeholder="Name, phone, licence or number plate"
            onChange={(event) => {
              setPage(1);
              setSearch(event.target.value);
            }}
          />
        </label>

        <label className="field">
          <span className="field__label">City</span>
          <select
            className="input"
            value={city}
            onChange={(event) => {
              setPage(1);
              setCity(event.target.value);
            }}
          >
            <option value="">Every city I cover</option>
            {(board.data?.cities ?? []).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>

        <div className="field">
          <span className="field__label">Status</span>
          <div className="drivers__chips">
            {DRIVER_VERIFICATION_STATUS.map((status) => (
              <button
                key={status}
                type="button"
                className={`chip${statuses.includes(status) ? ' chip--on' : ''}`}
                onClick={() => toggleStatus(status)}
              >
                {STATUS_LABEL[status]}
                <span className="chip__count">{board.data?.counts[statusKey(status)] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="drivers__body">
        <section className="drivers__list card" aria-label="Drivers">
          {board.isPending ? <LoadingState label="Loading drivers" /> : null}
          {board.isError ? <ErrorState error={board.error} /> : null}
          {board.isSuccess && drivers.length === 0 ? (
            <EmptyState
              title="Nobody here"
              detail={
                search || statuses.length > 0 || city
                  ? 'No driver matches those filters.'
                  : 'No drivers yet. Add the first one.'
              }
            />
          ) : null}

          <ul className="drivers__rows">
            {drivers.map((driver) => (
              <li key={driver.id}>
                <button
                  type="button"
                  className={`drivers__row${driver.id === openId && !onboarding ? ' drivers__row--on' : ''}`}
                  onClick={() => {
                    setOnboarding(false);
                    setSelectedId(driver.id);
                  }}
                >
                  <span className="drivers__row-main">
                    <span className="drivers__row-name">{driver.fullName}</span>
                    <span className="drivers__row-meta mono">{driver.phone}</span>
                  </span>
                  <span className="drivers__row-side">
                    <span className={`pill pill--${STATUS_TONE[driver.verificationStatus]}`}>
                      {STATUS_LABEL[driver.verificationStatus]}
                    </span>
                    <span className="cell-sub">
                      {driver.city} · {AVAILABILITY_LABEL[driver.availability] ?? driver.availability}
                    </span>
                    {/* The reason somebody is looking at this list at all is
                        usually a document about to lapse. */}
                    {driver.hasBlockingDocumentIssue ? (
                      <span className="cell-sub cell-sub--warn">Paperwork needs attention</span>
                    ) : null}
                    <span className="cell-sub">Joined {formatDay(driver.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {board.data && board.data.totalPages > 1 ? (
            <nav className="drivers__pager" aria-label="Pages">
              <button
                type="button"
                className="button button--secondary"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(current - 1, 1))}
              >
                Previous
              </button>
              <span className="muted">
                Page {board.data.page} of {board.data.totalPages}
              </span>
              <button
                type="button"
                className="button button--secondary"
                disabled={page >= board.data.totalPages}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </nav>
          ) : null}
        </section>

        <section className="drivers__detail" aria-label="Driver record">
          {onboarding ? (
            <DriverOnboardingForm
              cities={board.data?.cities ?? []}
              onCancel={() => setOnboarding(false)}
              onCreated={(driver) => {
                setOnboarding(false);
                setSelectedId(driver.id);
              }}
            />
          ) : detail.isPending && openId ? (
            <div className="card">
              <LoadingState label="Loading the record" />
            </div>
          ) : selected ? (
            <DriverRecord key={selected.id} driver={selected} mayWrite={mayWrite} />
          ) : (
            <div className="card">
              <EmptyState title="No driver selected" detail="Choose somebody from the list." />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** The counts object keys off camelCase; the enum is snake_case. */
function statusKey(status: DriverVerificationStatus): 'pending' | 'documentsSubmitted' | 'verified' | 'rejected' | 'suspended' {
  return status === 'documents_submitted' ? 'documentsSubmitted' : status;
}
