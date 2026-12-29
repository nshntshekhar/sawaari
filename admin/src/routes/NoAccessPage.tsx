import { Link, useLocation } from 'react-router-dom';
import type { AdminPermission } from '@sawaari/shared';
import { useSession } from '../auth/session-context';

export function NoAccessPage(): JSX.Element {
  const { admin } = useSession();
  const required = (useLocation().state as { required?: AdminPermission[] } | null)?.required ?? [];

  return (
    <div>
      <h1 className="page-title">Not allowed</h1>
      <div className="card" style={{ maxWidth: 560, marginTop: 'var(--space-5)' }}>
        <div className="card-body">
          <p>
            Your role{admin ? ` (${admin.role})` : ''} does not open this section.
            {required.length > 0 ? ` It needs: ${required.join(', ')}.` : ''}
          </p>
          <p className="muted" style={{ marginTop: 'var(--space-3)' }}>
            Ask a super admin to change your role, or sign in with an account that has it.
          </p>
          <Link to="/live" className="button" style={{ marginTop: 'var(--space-4)' }}>
            Back to live trips
          </Link>
        </div>
      </div>
    </div>
  );
}

export function NotFoundPage(): JSX.Element {
  return (
    <div>
      <h1 className="page-title">No such page</h1>
      <div className="card" style={{ maxWidth: 480, marginTop: 'var(--space-5)' }}>
        <div className="card-body">
          <p className="muted">That address does not match any section of the console.</p>
          <Link to="/live" className="button" style={{ marginTop: 'var(--space-4)' }}>
            Back to live trips
          </Link>
        </div>
      </div>
    </div>
  );
}
