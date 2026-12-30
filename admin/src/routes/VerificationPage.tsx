import { useMemo, useState } from 'react';
import { DRIVER_VERIFICATION_STATUS } from '@sawaari/shared';
import type { AdminDriver, AdminDriverQuery, DriverVerificationStatus } from '@sawaari/shared';
import { useDriverBoard, useRejectDriver, useVerifyDriver } from '../hooks/useDrivers';
import { useSession } from '../auth/session-context';
import { DocumentList } from '../components/DocumentList';
import { EmptyState, ErrorState, LoadingState, describe } from '../components/states';
import { formatDate, formatDateTime } from '../lib/time';
import './verification.css';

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

/** The default view: everyone waiting on a decision. */
const AWAITING: DriverVerificationStatus[] = ['pending', 'documents_submitted'];

/**
 * Driver verification (OPS-05).
 *
 * The queue on the left, the application on the right. Deciding is a
 * two-permission screen: everyone can read it, only `drivers.verify` sees the
 * buttons — and the API refuses regardless, so the hidden buttons are a
 * courtesy rather than the boundary.
 */
export function VerificationPage(): JSX.Element {
  const { can } = useSession();
  const mayDecide = can('drivers.verify');

  const [statuses, setStatuses] = useState<DriverVerificationStatus[]>(AWAITING);
  const [city, setCity] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const query = useMemo<AdminDriverQuery>(
    () => ({
      status: statuses.length > 0 ? statuses : undefined,
      ...(city ? { cities: [city] } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
      pageSize: PAGE_SIZE,
    }),
    [statuses, city, search],
  );

  const { data, isPending, isFetching, error, refetch } = useDriverBoard(query);

  const selected =
    data?.drivers.find((driver) => driver.id === selectedId) ?? data?.drivers[0] ?? null;

  if (isPending && !data) return <LoadingState label="Loading the verification queue" />;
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

  return (
    <div className="verify">
      <header className="verify__header">
        <div>
          <h1 className="page-title">Driver verification</h1>
          <p className="page-subtitle">
            {data.counts.awaitingReview === 0
              ? 'Nobody is waiting on a decision'
              : `${data.counts.awaitingReview} waiting on a decision`}
            {' · '}
            {data.counts.verified} verified · {data.counts.rejected} rejected
            {isFetching ? ' · refreshing' : ''}
          </p>
        </div>

        <div className="verify__filters">
          <div className="field">
            <label htmlFor="verify-search">Search</label>
            <input
              id="verify-search"
              className="input"
              type="search"
              placeholder="Name, phone, licence or plate"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="verify-status">Showing</label>
            <select
              id="verify-status"
              className="select"
              value={statuses.length === AWAITING.length ? 'awaiting' : (statuses[0] ?? 'all')}
              onChange={(event) => {
                const value = event.target.value;
                setSelectedId(null);
                if (value === 'awaiting') setStatuses(AWAITING);
                else if (value === 'all') setStatuses([]);
                else setStatuses([value as DriverVerificationStatus]);
              }}
            >
              <option value="awaiting">Waiting on a decision</option>
              <option value="all">Everyone</option>
              {DRIVER_VERIFICATION_STATUS.map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABEL[status]}
                </option>
              ))}
            </select>
          </div>

          {data.cities.length > 1 ? (
            <div className="field">
              <label htmlFor="verify-city">City</label>
              <select
                id="verify-city"
                className="select"
                value={city}
                onChange={(event) => {
                  setCity(event.target.value);
                  setSelectedId(null);
                }}
              >
                <option value="">All cities</option>
                {data.cities.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      </header>

      <div className="verify__body">
        <div className="card verify__queue">
          <div className="card-header">
            <h2 className="section-title">Queue</h2>
            <span className="muted">
              {data.total} {data.total === 1 ? 'driver' : 'drivers'}
            </span>
          </div>

          {data.drivers.length === 0 ? (
            <EmptyState
              title="Nothing to review"
              detail="No driver matches these filters."
            />
          ) : (
            <ul className="verify__list">
              {data.drivers.map((driver) => (
                <li key={driver.id}>
                  <button
                    type="button"
                    className={`verify__item${driver.id === selected?.id ? ' verify__item--active' : ''}`}
                    onClick={() => setSelectedId(driver.id)}
                  >
                    <span className="verify__item-top">
                      <span className="verify__item-name">{driver.fullName}</span>
                      <span className={`pill pill--${STATUS_TONE[driver.verificationStatus]}`}>
                        {STATUS_LABEL[driver.verificationStatus]}
                      </span>
                    </span>
                    <span className="cell-sub">
                      {driver.city} · applied {formatDate(driver.createdAt.slice(0, 10))}
                    </span>
                    {driver.hasBlockingDocumentIssue ? (
                      <span className="verify__flag">Documents need attention</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {selected ? (
          <DriverPanel driver={selected} mayDecide={mayDecide} />
        ) : (
          <div className="card">
            <EmptyState title="Select a driver" detail="Pick someone from the queue to review." />
          </div>
        )}
      </div>
    </div>
  );
}

function DriverPanel({
  driver,
  mayDecide,
}: {
  driver: AdminDriver;
  mayDecide: boolean;
}): JSX.Element {
  const verify = useVerifyDriver();
  const reject = useRejectDriver();
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const blocking = driver.documents.filter((document) => document.status === 'expired');
  const alreadyDecided =
    driver.verificationStatus === 'verified' || driver.verificationStatus === 'rejected';
  const actionError = verify.error ?? reject.error;

  return (
    <div className="card verify__detail">
      <div className="card-header">
        <div>
          <h2 className="section-title">{driver.fullName}</h2>
          <span className="cell-sub mono">{driver.phone}</span>
        </div>
        <span className={`pill pill--${STATUS_TONE[driver.verificationStatus]}`}>
          {STATUS_LABEL[driver.verificationStatus]}
        </span>
      </div>

      <div className="card-body verify__facts">
        <Fact label="City">
          {driver.city}
          {driver.district && driver.district !== driver.city ? `, ${driver.district}` : ''}
        </Fact>
        <Fact label="Address">{driver.addressLine ?? '—'}</Fact>
        <Fact label="Licence">
          <span className="mono">{driver.licenseNumber}</span>
        </Fact>
        <Fact label="Aadhaar">
          {driver.aadhaarLast4 ? (
            <>
              <span className="mono">•••• {driver.aadhaarLast4}</span>
              {driver.aadhaarVerified ? '' : ' (not checked)'}
            </>
          ) : (
            'Not provided'
          )}
        </Fact>
        <Fact label="Applied">{formatDateTime(driver.createdAt)}</Fact>
        <Fact label="Payout">
          {driver.upiId ?? (driver.bankAccountLast4 ? `•••• ${driver.bankAccountLast4}` : '—')}
        </Fact>
      </div>

      {driver.verificationStatus === 'rejected' && driver.rejectionReason ? (
        <div className="verify__notice verify__notice--danger">
          <strong>Rejected.</strong> {driver.rejectionReason}
          {driver.verifiedByAdminName ? ` — ${driver.verifiedByAdminName}` : ''}
        </div>
      ) : null}

      {driver.verificationStatus === 'verified' ? (
        <div className="verify__notice verify__notice--success">
          <strong>Verified</strong>
          {driver.verifiedAt ? ` on ${formatDateTime(driver.verifiedAt)}` : ''}
          {driver.verifiedByAdminName ? ` by ${driver.verifiedByAdminName}` : ''}.
        </div>
      ) : null}

      <div className="card-header">
        <h3 className="section-title">Vehicles</h3>
      </div>
      <div className="card-body">
        {driver.vehicles.length === 0 ? (
          <p className="muted">No vehicle registered yet — the application is incomplete.</p>
        ) : (
          <ul className="verify__vehicles">
            {driver.vehicles.map((vehicle) => (
              <li key={vehicle.id}>
                <span className="mono">{vehicle.registrationNumber}</span>
                <span className="cell-sub">
                  {[vehicle.make, vehicle.model, vehicle.colour].filter(Boolean).join(' · ')}
                  {vehicle.manufactureYear ? ` · ${vehicle.manufactureYear}` : ''}
                </span>
                <span className="pill pill--neutral">{vehicle.vehicleTypeName}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card-header">
        <h3 className="section-title">Documents</h3>
        {blocking.length > 0 ? (
          <span className="pill pill--danger">
            {blocking.length} expired
          </span>
        ) : null}
      </div>
      <DocumentList documents={driver.documents} />

      {mayDecide ? (
        <div className="verify__actions">
          {actionError ? (
            <p className="verify__notice verify__notice--danger" role="alert">
              {describe(actionError).detail}
            </p>
          ) : null}

          {blocking.length > 0 ? (
            <p className="muted">
              Cannot verify while {blocking.length === 1 ? 'a document has' : 'documents have'}{' '}
              expired. Reject with a reason so the driver knows what to re-submit.
            </p>
          ) : null}

          {rejecting ? (
            <div className="verify__reject">
              <div className="field">
                <label htmlFor="reject-reason">Reason, shown to the driver</label>
                <textarea
                  id="reject-reason"
                  className="input verify__textarea"
                  rows={3}
                  value={reason}
                  placeholder="The insurance certificate expired on 11 Dec. Upload a current one and re-apply."
                  onChange={(event) => setReason(event.target.value)}
                />
              </div>
              <div className="verify__buttons">
                <button
                  type="button"
                  className="button button--secondary"
                  onClick={() => {
                    setRejecting(false);
                    setReason('');
                    reject.reset();
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="button button--danger"
                  disabled={reason.trim().length < 10 || reject.isPending}
                  onClick={() => {
                    reject.mutate(
                      { id: driver.id, reason },
                      {
                        onSuccess: () => {
                          setRejecting(false);
                          setReason('');
                        },
                      },
                    );
                  }}
                >
                  {reject.isPending ? 'Rejecting…' : 'Reject application'}
                </button>
              </div>
            </div>
          ) : (
            <div className="verify__buttons">
              <button
                type="button"
                className="button button--secondary"
                disabled={driver.verificationStatus === 'rejected'}
                onClick={() => {
                  verify.reset();
                  setRejecting(true);
                }}
              >
                Reject
              </button>
              <button
                type="button"
                className="button"
                disabled={blocking.length > 0 || alreadyDecided || verify.isPending}
                onClick={() => {
                  reject.reset();
                  verify.mutate(driver.id);
                }}
              >
                {verify.isPending ? 'Verifying…' : 'Verify driver'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="verify__actions">
          <p className="muted">
            Your role can read this queue but not decide on it. Ask an operations manager.
          </p>
        </div>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }): JSX.Element {
  return (
    <div className="fact">
      <span className="fact__label">{label}</span>
      <span className="fact__value">{children}</span>
    </div>
  );
}
