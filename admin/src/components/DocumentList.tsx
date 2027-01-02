import type { AdminDocument, DocumentStatus } from '@sawaari/shared';
import { formatDate } from '../lib/time';

const TONE: Record<DocumentStatus, string> = {
  missing: 'danger',
  expired: 'danger',
  expiring: 'warning',
  valid: 'success',
  not_on_file: 'neutral',
};

const LABEL: Record<DocumentStatus, string> = {
  missing: 'Missing',
  expired: 'Expired',
  expiring: 'Expiring',
  valid: 'Valid',
  // Not required of this vehicle — a bike with no permit, say. Reported so
  // the operator can see it, not coloured as a failure.
  not_on_file: 'Not applicable',
};

/**
 * What an operator reads before deciding.
 *
 * Expired and missing come first, because they are the reason to say no and
 * an operator scanning a list should not have to find them. Within a status
 * the original order is kept, so a driver's papers stay grouped by vehicle.
 */
const ORDER: Record<DocumentStatus, number> = {
  expired: 0,
  missing: 1,
  expiring: 2,
  valid: 3,
  not_on_file: 4,
};

export function DocumentList({ documents }: { documents: readonly AdminDocument[] }): JSX.Element {
  const sorted = [...documents].sort((a, b) => ORDER[a.status] - ORDER[b.status]);

  return (
    <ul className="documents">
      {sorted.map((document, index) => (
        <li key={`${document.label}-${index}`} className="documents__row">
          <div className="documents__main">
            <span className="documents__label">{document.label}</span>
            <span className="cell-sub mono">
              {document.reference ?? (document.required ? 'No number on file' : '—')}
            </span>
          </div>

          <div className="documents__expiry">
            {document.expiry ? (
              <>
                <span>{formatDate(document.expiry)}</span>
                <span className="cell-sub">{describeDays(document.daysToExpiry)}</span>
              </>
            ) : (
              <span className="cell-sub">No expiry</span>
            )}
          </div>

          <span className={`pill pill--${TONE[document.status]}`}>
            {document.statusLabel ?? LABEL[document.status]}
          </span>
        </li>
      ))}
    </ul>
  );
}

function describeDays(days: number | null): string {
  if (days === null) return '';
  if (days < 0) return `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} ago`;
  if (days === 0) return 'today';
  return `in ${days} ${days === 1 ? 'day' : 'days'}`;
}
