import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useSession } from '../auth/session-context';
import { describe } from '../components/states';
import { ServiceError } from '../services';
import { env } from '../config/env';
import './login.css';

interface LocationState {
  from?: string;
}

export function LoginPage(): JSX.Element {
  const { status, login } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as LocationState | null)?.from ?? '/live';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'authenticated') return <Navigate to={from} replace />;

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (caught) {
      // On this page a 401 means the credentials are wrong, not that a
      // session expired — so show what the API actually said rather than
      // describe()'s "sign in again", which would be nonsense here.
      setError(
        caught instanceof ServiceError && caught.isAuthFailure
          ? caught.message
          : describe(caught).detail,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login">
      <form
        className="login__card card"
        onSubmit={(event) => {
          void onSubmit(event);
        }}
      >
        <div className="login__brand">
          <span className="login__mark" aria-hidden="true">
            स
          </span>
          <div>
            <h1 className="section-title">Sawaari Operations</h1>
            <p className="page-subtitle">Sign in with your console account</p>
          </div>
        </div>

        {error ? (
          <p className="login__error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            className="input"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        <button type="submit" className="button button--block" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>

        {env.useMockData ? <DemoAccounts onPick={setEmail} /> : null}
      </form>
    </div>
  );
}

/**
 * Only rendered while VITE_USE_MOCK_DATA is on. These are the accounts
 * database/seed_data.sql creates, and they exist so the five roles can be
 * compared side by side — sign in as the support agent and the fare rules
 * disappear from the sidebar. The password is the seed's, and it is printed
 * here because mock mode has no real account to protect.
 */
function DemoAccounts({ onPick }: { onPick: (email: string) => void }): JSX.Element {
  const accounts = [
    { email: 'amit.ranjan@sawaari.in', role: 'Super admin', scope: 'All cities' },
    { email: 'kavita.sharma@sawaari.in', role: 'Operations manager', scope: 'Patna' },
    { email: 'deepak.kumar@sawaari.in', role: 'Support agent', scope: '3 cities' },
    { email: 'neha.verma@sawaari.in', role: 'Finance', scope: 'All cities' },
    { email: 'rakesh.prasad@sawaari.in', role: 'Read only', scope: 'Patna' },
  ];

  return (
    <div className="login__demo">
      <p className="login__demo-title">
        Demo accounts — password <code>Sawaari@123</code>
      </p>
      <ul>
        {accounts.map((account) => (
          <li key={account.email}>
            <button type="button" className="login__demo-pick" onClick={() => onPick(account.email)}>
              {account.role}
            </button>
            <span className="muted">{account.scope}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
