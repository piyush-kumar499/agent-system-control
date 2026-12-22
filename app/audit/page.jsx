'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Notice, Page, State, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Audit & sessions.
 *
 * Every panel mutation is recorded server-side with its actor, target and
 * outcome. The sessions card below it is the revoke list: a token stops
 * working the moment its session row is revoked.
 */

const OUTCOMES = [
  { key: 'all', label: 'Everything', ok: '' },
  { key: 'ok', label: 'Succeeded', ok: '1' },
  { key: 'failed', label: 'Failed', ok: '0' },
];

export default function AuditPage() {
  const [outcome, setOutcome] = useState('all');
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');

  const filter = OUTCOMES.find((entry) => entry.key === outcome) || OUTCOMES[0];
  const audit = useApi(() => company.audit({ limit: 200, ok: filter.ok }), [filter.ok]);
  const sessions = useApi(() => company.sessions(true), []);

  const entries = audit.data?.entries || [];
  const rows = sessions.data?.sessions || [];
  const currentId = sessions.data?.currentSessionId || null;

  const revoke = async (session) => {
    setBusy(session.id);
    setNotice(null);
    setError(null);
    try {
      const result = await company.revokeSession(session.id);
      if (result?.ok) {
        setNotice(
          session.id === currentId
            ? 'Your current session was revoked. You will be asked to sign in again.'
            : 'Session revoked.',
        );
        await sessions.reload();
      }
    } catch (err) {
      setError(err?.message || 'Could not revoke that session.');
    } finally {
      setBusy('');
    }
  };

  return (
    <Shell pathname="/audit">
      <Page
        eyebrow="Setup"
        title="Audit log & sessions"
        subtitle="Who changed what, when, and from where — and every browser session that can still act on the panel."
        actions={
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              audit.reload();
              sessions.reload();
            }}
            disabled={audit.loading || sessions.loading}
          >
            <RangeStatsBar sections={['activity']} />
            Refresh
          </button>
        }
      >
        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <Card
          title="Audit trail"
          subtitle="Every create, update, delete and action taken through the API. Secrets are never recorded."
        >
          <div className="tabs">
            {OUTCOMES.map((entry) => (
              <button
                key={entry.key}
                type="button"
                className={`tab${outcome === entry.key ? ' is-active' : ''}`}
                onClick={() => setOutcome(entry.key)}
              >
                {entry.label}
              </button>
            ))}
          </div>

          <State loading={audit.loading} error={audit.error} onRetry={audit.reload}>
            {entries.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Target</th>
                      <th>Outcome</th>
                      <th>Path</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry) => (
                      <tr key={entry.id}>
                        <td className="soft">{relativeTime(entry.createdAt)}</td>
                        <td>
                          {entry.actorName || entry.actorEmail || entry.actorId || (
                            <span className="soft">Unknown</span>
                          )}
                          {entry.actorRole ? (
                            <>
                              {' '}
                              <Badge tone="neutral">{entry.actorRole}</Badge>
                            </>
                          ) : null}
                        </td>
                        <td>
                          <Badge tone={entry.action === 'delete' ? 'bad' : 'neutral'}>
                            {entry.action}
                          </Badge>
                        </td>
                        <td>
                          {entry.targetType}
                          {entry.targetId ? (
                            <span className="soft"> · {String(entry.targetId).slice(0, 18)}</span>
                          ) : null}
                        </td>
                        <td>
                          <Badge tone={entry.statusCode < 400 ? 'good' : 'bad'}>
                            {entry.statusCode || '—'}
                          </Badge>
                        </td>
                        <td className="soft" style={{ fontSize: 11.5 }}>
                          {entry.method} {entry.path}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">No audit entries match this view yet.</div>
            )}
          </State>
        </Card>

        <Card
          title="Sessions"
          subtitle="Each sign-in creates a session. Revoke one and its token stops working on the next request."
        >
          <State loading={sessions.loading} error={sessions.error} onRetry={sessions.reload}>
            {rows.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Device</th>
                      <th>User</th>
                      <th>Role</th>
                      <th>Started</th>
                      <th>Last seen</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((session) => (
                      <tr key={session.id}>
                        <td>
                          <span title={session.userAgent || ''}>
                            {(session.userAgent || 'Unknown device').slice(0, 60)}
                          </span>
                          {session.id === currentId ? (
                            <>
                              {' '}
                              <Badge tone="good">This session</Badge>
                            </>
                          ) : null}
                          {session.ip ? (
                            <small className="soft" style={{ display: 'block' }}>
                              {session.ip} · {session.via || 'password'}
                            </small>
                          ) : null}
                        </td>
                        <td className="soft">{session.email || session.name || session.userId}</td>
                        <td>
                          <Badge tone="neutral">{session.role}</Badge>
                        </td>
                        <td className="soft">{relativeTime(session.createdAt)}</td>
                        <td className="soft">{relativeTime(session.lastSeenAt || session.createdAt)}</td>
                        <td>
                          <Badge
                            tone={
                              session.status === 'active'
                                ? 'good'
                                : session.status === 'revoked'
                                  ? 'bad'
                                  : 'neutral'
                            }
                          >
                            {session.status}
                          </Badge>
                        </td>
                        <td>
                          {session.status === 'active' ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              disabled={Boolean(busy)}
                              onClick={() => revoke(session)}
                            >
                              {busy === session.id ? 'Revoking…' : 'Revoke'}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">No sessions recorded yet.</div>
            )}
          </State>
        </Card>
      </Page>
    </Shell>
  );
}
