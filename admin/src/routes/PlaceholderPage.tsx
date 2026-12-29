import { useLocation } from 'react-router-dom';
import { NAV_ITEMS } from '../navigation/nav-items';

/**
 * What an unbuilt section says.
 *
 * It names the go-live task that builds it rather than saying "coming soon",
 * so anyone clicking around the console can see exactly how much of it exists
 * — and so this page is never mistaken for a feature that is merely broken.
 */
export function PlaceholderPage(): JSX.Element {
  const { pathname } = useLocation();
  const item = NAV_ITEMS.find((candidate) => candidate.to === pathname);

  return (
    <div className="placeholder">
      <h1 className="page-title">{item?.label ?? 'Not built yet'}</h1>
      <div className="card" style={{ maxWidth: 560, marginTop: 'var(--space-5)' }}>
        <div className="card-body">
          <p>{item?.description ?? 'This section has not been built.'}</p>
          {item?.tracker ? (
            <p className="muted" style={{ marginTop: 'var(--space-3)' }}>
              Tracked as <strong>{item.tracker}</strong> in the go-live tracker. Nothing here reads
              or writes data yet.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
