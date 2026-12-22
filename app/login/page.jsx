'use client';

import { useEffect, useState } from 'react';
import { company, getToken, login } from '@/lib/api';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // A stale token is worse than none: verify it before skipping the form.
    // No token at all means no request — a guaranteed 401 in the console.
    if (!getToken()) return;
    (async () => {
      try {
        await company.cycleStatus();
        window.location.replace('/');
      } catch {
        /* stay on the form */
      }
    })();
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email.trim().toLowerCase(), password);
      window.location.replace('/');
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <span className="brand-mark">E</span>
          <span className="brand-text">
            <strong>Edulari</strong>
            <small>Agent company control</small>
          </span>
        </div>
        <h1>Sign in</h1>
        <p>Owner and Chairman access. The company keeps working while you are away.</p>

        <label className="field">
          <span>Email</span>
          <input
            type="email"
            name="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            required
          />
        </label>

        <label className="field">
          <span>Password</span>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>

        {error ? <p className="error">{error.message}</p> : null}

        <button type="submit" className="btn" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
