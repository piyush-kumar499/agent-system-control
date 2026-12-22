'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { Card, Notice, Page, State, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Chairman (Mitra): a login role above the CEO and below the Owner.
 * Not an agent. The Chairman can run the whole company day to day —
 * talk to CEO/Manager/Sub-managers, give orders, set caps, see reports
 * and approvals — but providers/keys and owner-level decisions stay
 * with the Owner. Only the Owner sets the Chairman email/password here.
 */
export default function ChairmanPage() {
  const info = useApi(() => company.chairman(), []);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [email, setEmail] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMessage, setEmailMessage] = useState(null);
  const [emailError, setEmailError] = useState(null);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      await company.setChairmanPassword(password);
      setPassword('');
      setMessage(
        'Chairman password set. Any existing Chairman sign-in has been signed out; Mitra can now sign in as Chairman with the email above and the new password.',
      );
      info.reload?.();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const saveEmail = async (event) => {
    event.preventDefault();
    setEmailBusy(true);
    setEmailMessage(null);
    setEmailError(null);
    try {
      const result = await company.setChairmanEmail(email.trim());
      setEmail('');
      setEmailMessage(
        `Chairman email changed to ${result.email}. Any existing Chairman sign-in has been signed out; Mitra can now sign in with this email and the same password.`,
      );
      info.reload?.();
    } catch (err) {
      setEmailError(err);
    } finally {
      setEmailBusy(false);
    }
  };

  const data = info.data;
  const isOwner = data?.yourRole === 'owner';

  return (
    <Shell pathname="/chairman">
      <Page
        eyebrow="Leadership"
        title="Chairman"
        subtitle="Mitra — above the CEO, below the Owner. A login role, not an agent."
      >
        <State loading={info.loading} error={info.error} onRetry={info.reload}>
          {data ? (
            <>
              <Card title={data.name} subtitle={data.position}>
                <p>
                  <strong>Sign-in email:</strong> {data.email}
                  <br />
                  <strong>Status:</strong>{' '}
                  {data.configured
                    ? 'Chairman login is set up.'
                    : 'Chairman login is not set up yet — the Owner sets the password below.'}
                  <br />
                  <strong>You are signed in as:</strong> {data.yourRole}
                </p>
                <h3>Chairman can</h3>
                <ul>
                  {data.can.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <h3>Chairman cannot</h3>
                <ul>
                  {data.cannot.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <p>
                  <a href="/talk/ceo">Talk to CEO</a> · <a href="/talk/manager">Talk to Manager</a> ·{' '}
                  <a href="/talk/submanager">Talk to Sub-manager</a> · <a href="/reports">Daily report</a> ·{' '}
                  <a href="/owner">Approvals</a>
                </p>
              </Card>

              {isOwner ? (
                <>
                <Card
                  title="Change Chairman email"
                  subtitle="Owner only. The password stays the same; the old email will stop working."
                >
                  <form onSubmit={saveEmail}>
                    <label className="field">
                      <span>New Chairman sign-in email</span>
                      <input
                        type="email"
                        autoComplete="off"
                        placeholder={data.email}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                      />
                    </label>
                    {emailMessage ? <Notice>{emailMessage}</Notice> : null}
                    {emailError ? <p className="error">{emailError.message}</p> : null}
                    <button type="submit" className="btn" disabled={emailBusy}>
                      {emailBusy ? 'Saving…' : 'Change Chairman email'}
                    </button>
                  </form>
                </Card>

                <Card
                  title="Set Chairman password"
                  subtitle="Owner only. Stored hashed on the server; never shown again."
                >
                  <form onSubmit={save}>
                    <label className="field">
                      <span>New Chairman password (at least 8 characters)</span>
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={8}
                      />
                    </label>
                    {message ? <Notice>{message}</Notice> : null}
                    {error ? <p className="error">{error.message}</p> : null}
                    <button type="submit" className="btn" disabled={busy}>
                      {busy ? 'Saving…' : 'Set Chairman password'}
                    </button>
                  </form>
                </Card>
                </>
              ) : (
                <Notice>Only the Owner can change the Chairman email or password.</Notice>
              )}
            </>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
