'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { login } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const [skip, setSkip] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setSkip(reduced || window.localStorage.getItem('agent_office_skip_entry') === '1');
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(password);
      if (skip) {
        router.replace('/');
        return;
      }
      setOpened(true);
      window.setTimeout(() => router.replace('/'), 950);
    } catch (err) {
      setError(err);
      setBusy(false);
      setOpened(false);
    }
  };

  const toggleSkip = (value) => {
    setSkip(value);
    window.localStorage.setItem('agent_office_skip_entry', value ? '1' : '0');
  };

  return (
    <div className={`entrance${opened ? ' entrance-open' : ''}`}>
      <div className="entrance-building">
        <div className="entrance-sign">Edulari · AI Instructor Headquarters</div>
        <div className="entrance-doors">
          <div className="door door-left"><i className="door-lock" /></div>
          <div className="door door-right"><i className="door-lock" /></div>
          <div className="entrance-light" />
        </div>
        <div className="entrance-floor" />
      </div>
      <form className="entrance-panel" onSubmit={submit}>
        <h1>Enter the office</h1>
        <p className="muted">Private control panel for Edulari AI instructors.</p>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error ? <p className="error">Incorrect password. The doors stay locked.</p> : null}
        <button className="btn" type="submit" disabled={busy} style={{ width: '100%' }}>
          {busy ? 'Verifying…' : 'Unlock & enter'}
        </button>
        <label className="skip-entry">
          <input type="checkbox" checked={skip} onChange={(e) => toggleSkip(e.target.checked)} />
          Skip entry animation next time
        </label>
        <p className="muted" style={{ fontSize: 11 }}>
          {skip ? 'Animation skipped. You can turn it back on here.' : 'The doors open only after the server confirms your password.'}
        </p>
      </form>
    </div>
  );
}
