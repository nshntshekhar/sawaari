import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MIN_SOS_RESOLUTION_LENGTH } from '@sawaari/shared';
import type { AdminSosAlert, SosStatus } from '@sawaari/shared';
import { useAcknowledgeSos, useResolveSos, useSosBoard } from '../hooks/useSos';
import { useSession } from '../auth/session-context';
import { TripMap } from '../components/TripMap';
import { EmptyState, ErrorState, LoadingState, describe } from '../components/states';
import { formatAge, formatDateTime } from '../lib/time';
import './sos-inbox.css';

/**
 * The SOS inbox (OPS-07).
 *
 * Ordered by who has been waiting longest, not by what arrived last. The
 * first thing an operator does with an alarm is telephone somebody, so the
 * phone numbers are on the card rather than a click away, as tel: links that
 * work from a desk phone or a softphone.
 *
 * Closed alerts stay on the screen, below the open ones. An inbox that
 * empties itself hides the thing you want twenty minutes later, which is what
 * the last person decided and why.
 */
export function SosInboxPage(): JSX.Element {
  const [includeClosed, setIncludeClosed] = useState(true);
  const { permissions } = useSession();
  const mayAnswer = permissions.includes('sos.write');

  const board = useSosBoard({ includeClosed });
  const acknowledge = useAcknowledgeSos();
  const resolve = useResolveSos();

  if (board.isPending && !board.data) return <LoadingState label="Loading the SOS inbox" />;
  if (board.isError && !board.data) {
    return <ErrorState error={board.error} onRetry={() => void board.refetch()} />;
  }

  const data = board.data;
  if (!data) return <LoadingState label="Loading the SOS inbox" />;

  const open = data.alerts.filter((alert) => isOpen(alert.status));
  const closed = data.alerts.filter((alert) => !isOpen(alert.status));
  const actionError = acknowledge.error ?? resolve.error;

  return (
    <section className="sos">
      <header className="sos__header">
        <div>
          <h1 className="page-title">SOS inbox</h1>
          <p className="page-subtitle">
            {data.counts.open === 0
              ? 'Nothing open. Alerts appear here the moment somebody presses the button.'
              : data.counts.open === 1
                ? '1 alert still needs somebody.'
                : `${data.counts.open} alerts still need somebody.`}
            {board.isFetching ? ' · refreshing…' : null}
          </p>
        </div>
        <label className="sos__toggle">
          <input
            type="checkbox"
            checked={includeClosed}
            onChange={(event) => setIncludeClosed(event.target.checked)}
          />
          Show closed
        </label>
      </header>

      <div className="sos__counts">
        <Counter label="Waiting" value={data.counts.raised} tone="danger" />
        <Counter label="Picked up" value={data.counts.acknowledged} tone="warning" />
        <Counter label="Resolved" value={data.counts.resolved} tone="success" />
        <Counter label="False alarm" value={data.counts.falseAlarm} tone="neutral" />
      </div>

      {actionError ? (
        <p className="sos__notice" role="alert">
          {describe(actionError).detail}
        </p>
      ) : null}

      {open.length === 0 ? (
        <EmptyState
          title="No open alerts"
          detail="Nobody has pressed the panic button. This page refreshes on its own."
        />
      ) : (
        <ol className="sos__list">
          {open.map((alert) => (
            <AlertCard
              key={alert.id}
              alert={alert}
              mayAnswer={mayAnswer}
              busy={acknowledge.isPending || resolve.isPending}
              onAcknowledge={() => acknowledge.mutate(alert.id)}
              onResolve={(resolutionNote, falseAlarm) =>
                resolve.mutate({ id: alert.id, input: { resolutionNote, falseAlarm } })
              }
            />
          ))}
        </ol>
      )}

      {closed.length > 0 ? (
        <>
          <h2 className="section-title sos__closed-heading">Closed</h2>
          <ol className="sos__list sos__list--closed">
            {closed.map((alert) => (
              <AlertCard key={alert.id} alert={alert} mayAnswer={false} busy={false} />
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}

const isOpen = (status: SosStatus): boolean => status === 'raised' || status === 'acknowledged';

const STATUS: Record<SosStatus, { label: string; tone: string }> = {
  raised: { label: 'Waiting for somebody', tone: 'danger' },
  acknowledged: { label: 'Picked up', tone: 'warning' },
  resolved: { label: 'Resolved', tone: 'success' },
  false_alarm: { label: 'False alarm', tone: 'neutral' },
};

function Counter({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}): JSX.Element {
  return (
    <div className={`sos__count sos__count--${tone}`}>
      <span className="sos__count-value">{value}</span>
      <span className="sos__count-label">{label}</span>
    </div>
  );
}

function AlertCard({
  alert,
  mayAnswer,
  busy,
  onAcknowledge,
  onResolve,
}: {
  alert: AdminSosAlert;
  mayAnswer: boolean;
  busy: boolean;
  onAcknowledge?: () => void;
  onResolve?: (resolutionNote: string, falseAlarm: boolean) => void;
}): JSX.Element {
  const [note, setNote] = useState('');
  const status = STATUS[alert.status];
  const canClose = note.trim().length >= MIN_SOS_RESOLUTION_LENGTH;

  return (
    <li className={`card sos__card sos__card--${alert.status}`}>
      <div className="sos__card-head">
        <div>
          <p className="sos__who">
            {alert.raisedByName}{' '}
            <span className="muted">
              ({alert.raisedByType === 'rider' ? 'rider' : 'driver'})
            </span>
          </p>
          <p className="sos__when">
            Raised {formatAge(alert.createdAt)} · {formatDateTime(alert.createdAt)}
            {alert.city ? <> · {alert.city}</> : <> · no ride attached</>}
          </p>
        </div>
        <span className={`pill pill--${status.tone}`}>{status.label}</span>
      </div>

      {alert.note ? <p className="sos__note">“{alert.note}”</p> : null}

      <div className="sos__grid">
        <dl className="sos__facts">
          <div>
            <dt>Call them</dt>
            <dd>
              <a className="mono" href={`tel:${alert.raisedByPhone}`}>
                {alert.raisedByPhone || '—'}
              </a>
            </dd>
          </div>
          {alert.counterpartName ? (
            <div>
              <dt>{alert.raisedByType === 'rider' ? 'Driver' : 'Rider'}</dt>
              <dd>
                {alert.counterpartName}
                <div className="cell-sub">
                  <a className="mono" href={`tel:${alert.counterpartPhone ?? ''}`}>
                    {alert.counterpartPhone ?? '—'}
                  </a>
                </div>
              </dd>
            </div>
          ) : null}
          <div>
            <dt>Ride</dt>
            <dd>
              {alert.tripId && alert.tripCode ? (
                <>
                  <Link className="mono" to={`/trips/${alert.tripId}`}>
                    {alert.tripCode}
                  </Link>
                  {alert.tripStatus ? (
                    <div className="cell-sub">{alert.tripStatus.replace('_', ' ')}</div>
                  ) : null}
                </>
              ) : (
                <span className="muted">Not during a ride</span>
              )}
            </dd>
          </div>
          {alert.vehicleRegistration ? (
            <div>
              <dt>Vehicle</dt>
              <dd className="mono">{alert.vehicleRegistration}</dd>
            </div>
          ) : null}
          <div>
            {/* While it is open this is a clock the operator is racing; once it
                is closed the same number is a record of how long that took. */}
            <dt>{isOpen(alert.status) ? 'Open for' : 'Took'}</dt>
            <dd>{formatDuration(alert.secondsOpen)}</dd>
          </div>
          {alert.acknowledgedByName ? (
            <div>
              <dt>Picked up by</dt>
              <dd>
                {alert.acknowledgedByName}
                {alert.acknowledgedAt ? (
                  <div className="cell-sub">{formatAge(alert.acknowledgedAt)}</div>
                ) : null}
              </dd>
            </div>
          ) : null}
        </dl>

        {alert.location ? (
          <div className="sos__map">
            <TripMap trips={[]} trail={[syntheticPoint(alert)]} fitMaxZoom={16} />
            <p className="cell-sub">Where the phone was when the button went.</p>
          </div>
        ) : (
          <p className="muted">No position was sent with this alert.</p>
        )}
      </div>

      {alert.resolutionNote ? (
        <p className="sos__outcome">
          <strong>Closed:</strong> {alert.resolutionNote}
        </p>
      ) : null}

      {mayAnswer && alert.status === 'raised' ? (
        <div className="sos__actions">
          <button type="button" className="button" disabled={busy} onClick={onAcknowledge}>
            {busy ? 'Picking up…' : 'Pick this up'}
          </button>
          <p className="muted">
            Records your name against it, so nobody else answers the same alarm.
          </p>
        </div>
      ) : null}

      {mayAnswer && alert.status === 'acknowledged' ? (
        <div className="sos__actions sos__actions--close">
          <label className="field">
            <span>What happened?</span>
            <textarea
              className="input sos__textarea"
              rows={2}
              value={note}
              placeholder="Spoke to the rider; driver had diverted for roadworks. Both fine."
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div className="sos__buttons">
            <button
              type="button"
              className="button"
              disabled={!canClose || busy}
              onClick={() => onResolve?.(note.trim(), false)}
            >
              Close as handled
            </button>
            <button
              type="button"
              className="button button--secondary"
              disabled={!canClose || busy}
              onClick={() => onResolve?.(note.trim(), true)}
            >
              Close as false alarm
            </button>
          </div>
          <p className="muted">
            Either way it needs at least {MIN_SOS_RESOLUTION_LENGTH} characters. It is kept
            permanently and read back long afterwards.
          </p>
        </div>
      ) : null}
    </li>
  );
}

/**
 * TripMap draws trips and a trail. An alert is a single point with no ride, so
 * it is handed over as a one-point trail rather than teaching the map a third
 * kind of thing to render.
 */
function syntheticPoint(alert: AdminSosAlert) {
  return {
    id: 1,
    tripId: alert.tripId ?? alert.id,
    driverId: alert.raisedById,
    location: alert.location as { longitude: number; latitude: number },
    bearing: null,
    speedKmph: null,
    accuracyM: null,
    recordedAt: alert.createdAt,
  };
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}
