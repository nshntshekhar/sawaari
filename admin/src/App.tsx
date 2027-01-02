import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './auth/RequireAuth';
import { AppShell } from './components/AppShell';
import { LoginPage } from './routes/LoginPage';
import { LiveTripsPage } from './routes/LiveTripsPage';
import { TripSearchPage } from './routes/TripSearchPage';
import { TripDetailPage } from './routes/TripDetailPage';
import { SosInboxPage } from './routes/SosInboxPage';
import { VerificationPage } from './routes/VerificationPage';
import { PlaceholderPage } from './routes/PlaceholderPage';
import { NoAccessPage, NotFoundPage } from './routes/NoAccessPage';
import { NAV_ITEMS } from './navigation/nav-items';

/**
 * Every route the console has.
 *
 * The sections that are not built yet are still routed, each behind the same
 * permission its finished version will need, so the guard is exercised from
 * the first day rather than retrofitted screen by screen.
 */
export function App(): JSX.Element {
  const unbuilt = NAV_ITEMS.filter((item) => !item.ready);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/live" replace />} />
          <Route path="/no-access" element={<NoAccessPage />} />

          <Route element={<RequireAuth permissions={['trips.read']} />}>
            <Route path="/live" element={<LiveTripsPage />} />
            <Route path="/trips" element={<TripSearchPage />} />
            <Route path="/trips/:id" element={<TripDetailPage />} />
          </Route>

          {/* Reading the queue is drivers.read; the buttons inside need
              drivers.verify, which the API enforces regardless. */}
          <Route element={<RequireAuth permissions={['sos.read']} />}>
            <Route path="/sos" element={<SosInboxPage />} />
          </Route>

          <Route element={<RequireAuth permissions={['drivers.read']} />}>
            <Route path="/verification" element={<VerificationPage />} />
          </Route>

          {unbuilt.map((item) => (
            <Route key={item.to} element={<RequireAuth permissions={item.permissions} />}>
              <Route path={item.to} element={<PlaceholderPage />} />
            </Route>
          ))}

          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
