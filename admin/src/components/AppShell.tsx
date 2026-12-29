import { NavLink, Outlet } from 'react-router-dom';
import { useSession } from '../auth/session-context';
import { services } from '../services';
import { NAV_GROUPS, NAV_ITEMS } from '../navigation/nav-items';
import './app-shell.css';

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super admin',
  ops_manager: 'Operations manager',
  support_agent: 'Support agent',
  finance: 'Finance',
  read_only: 'Read only',
};

export function AppShell(): JSX.Element {
  const { admin, permissions, logout } = useSession();

  const visible = NAV_ITEMS.filter((item) =>
    item.permissions.every((permission) => permissions.includes(permission)),
  );

  return (
    <div className="shell">
      <a className="visually-hidden" href="#main">
        Skip to content
      </a>

      <aside className="shell__sidebar">
        <div className="shell__brand">
          <span className="shell__brand-mark" aria-hidden="true">
            स
          </span>
          <span>
            <strong>Sawaari</strong>
            <span className="shell__brand-sub">Operations</span>
          </span>
        </div>

        <nav className="shell__nav" aria-label="Console sections">
          {NAV_GROUPS.map((group) => {
            const items = visible.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} className="shell__nav-group">
                <p className="shell__nav-heading">{group}</p>
                {items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `shell__nav-link${isActive ? ' shell__nav-link--active' : ''}`
                    }
                  >
                    <span>{item.label}</span>
                    {item.ready ? null : (
                      <span className="shell__nav-flag" title={`Not built yet — ${item.tracker}`}>
                        {item.tracker}
                      </span>
                    )}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="shell__main">
        <header className="shell__topbar">
          <span
            className={`pill ${services.kind === 'mock' ? 'pill--warning' : 'pill--success'}`}
            title={
              services.kind === 'mock'
                ? 'Reading JSON fixtures. Set VITE_USE_MOCK_DATA=false to call the API.'
                : 'Calling the API.'
            }
          >
            {services.kind === 'mock' ? 'Mock data' : 'Live API'}
          </span>

          <div className="shell__spacer" />

          {admin ? (
            <div className="shell__user">
              <span className="shell__user-name">{admin.fullName}</span>
              <span className="shell__user-role">
                {ROLE_LABEL[admin.role] ?? admin.role}
                {admin.cityScope && admin.cityScope.length > 0
                  ? ` · ${admin.cityScope.join(', ')}`
                  : ' · all cities'}
              </span>
            </div>
          ) : null}

          <button
            type="button"
            className="button button--ghost"
            onClick={() => {
              void logout();
            }}
          >
            Sign out
          </button>
        </header>

        <main id="main" className="shell__content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
