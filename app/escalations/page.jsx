'use client';

import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Notice, Page, State, Stat, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Escalations inbox.
 *
 * Agents raise an escalation when they need a human decision. Open items sit
 * at the top with the agent who raised them; the owner can acknowledge,
 * resolve with a note, dismiss or reopen. Every triage step is audited with
 * before/after snapshots by the API.
 */

const TABS = [
  { key: 'open', label: 'Open' },
  { key: 'acknowledged', label: 'Acknowledged' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'dismissed', label: 'Dismissed' },
  { key: '', label: 'All' },
];

const STATUS_TONE = {
  sent: 'warn',
  acknowledged: 'neutral',
  resolved: 'good',
  dismissed: 'neutral',
  closed: 'good',
};

export default function EscalationsPage() {
  const [tab, setTab] = useState('open');
  const [notes, setNotes] = useState({});
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const list = useApi(() => company.escalations(tab), [tab]);

  const reload = list.reload;
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) reload();
    }, 15_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const act = async (row, status) => {
    const note = String(notes[row.id] || '').trim();
    if (status === 'dismissed' && !note) {
      setError('Add a short note explaining why this escalation is dismissed.');
      return;
    }
    setBusyId(row.id);
    setError('');
    setNotice('');
    try {
      await company.triageEscalation(row.id, {
        status,
        ...(note ? { note } : {}),
      });
      const labels = {
        acknowledged: 'Acknowledged',
        resolved: 'Resolved',
        dismissed: 'Dismissed',
        sent: 'Reopened',
      };
      setNotice((labels[status] || 'Updated') + ' escalation from ' + (row.agentName || 'agent') + '.');
      setNotes((current) => ({ ...current, [row.id]: '' }));
      await list.reload();
    } catch (err) {
      setError(err?.message || 'Could not update the escalation.');
    } finally {
      setBusyId('');
    }
  };

  const data = list.data;
  const summary = data?.summary || {};
  const items = data?.items || [];

  return (
    <Shell pathname="/escalations">
      <Page
        eyebrow="Talk"
        title="Escalations"
        subtitle="Every decision an agent has raised to a human, open items first. Acknowledge, resolve with a note, dismiss or reopen — each change is audited."
        actions={
          <button type="button" className="btn btn-quiet" onClick={() => list.reload()} disabled={list.loading}>
            Refresh
          </button>
        }
      >
        <RangeStatsBar sections={['escalations']} />
        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <div className="grid grid-4 ops-stats">
          <Stat label="Open" value={String(summary.open ?? 0)} note="Waiting for a decision" tone={Number(summary.open || 0) > 0 ? 'warn' : 'good'} />
          <Stat label="Acknowledged" value={String(summary.acknowledged ?? 0)} note="Seen but not closed" />
          <Stat label="Resolved" value={String(summary.resolved ?? 0)} note="With a resolution note" tone="good" />
          <Stat label="Dismissed" value={String(summary.dismissed ?? 0)} note="No action needed" />
        </div>

        <div className="tabs esc-tabs">
          {TABS.map((entry) => (
            <button
              key={entry.key || 'all'}
              type="button"
              className={'tab' + (tab === entry.key ? ' is-active' : '')}
              onClick={() => setTab(entry.key)}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <State loading={list.loading} error={list.error} onRetry={() => list.reload()}>
          {items.length ? (
            <div className="esc-list">
              {items.map((row) => {
                const busy = busyId === row.id;
                const open = row.open;
                return (
                  <Card key={row.id} className={'esc-card' + (open ? '' : ' esc-card--closed')}>
                    <div className="esc-head">
                      <div className="esc-who">
                        <strong>{row.agentName || 'Unknown agent'}</strong>
                        {row.agentUsername ? <span className="work-handle">@{row.agentUsername}</span> : null}
                        {row.agentRole ? <Badge tone="neutral">{row.agentRole}</Badge> : null}
                        <Badge tone="neutral">{row.kind}</Badge>
                      </div>
                      <div className="esc-badges">
                        <Badge tone={STATUS_TONE[row.status] || 'neutral'}>{row.status}</Badge>
                        {open ? <Badge tone="warn">open</Badge> : <Badge tone="good">closed</Badge>}
                      </div>
                    </div>

                    <p className="esc-question">{row.question}</p>

                    <div className="esc-meta soft">
                      <span>Raised {relativeTime(row.createdAt)}</span>
                      {row.acknowledgedAt ? <span>Acknowledged {relativeTime(row.acknowledgedAt)}</span> : null}
                      {row.resolvedAt ? (
                        <span>
                          Closed {relativeTime(row.resolvedAt)}
                          {row.resolvedBy ? ' by ' + row.resolvedBy : ''}
                        </span>
                      ) : null}
                    </div>

                    {row.resolutionNote ? (
                      <div className="esc-note">
                        <strong>Note:</strong> {row.resolutionNote}
                      </div>
                    ) : null}

                    <div className="esc-actions">
                      <input
                        type="text"
                        value={notes[row.id] || ''}
                        maxLength={1000}
                        onChange={(event) => setNotes((current) => ({ ...current, [row.id]: event.target.value }))}
                        placeholder="Resolution note (required to dismiss)…"
                        aria-label={'Note for escalation from ' + (row.agentName || 'agent')}
                      />
                      <div className="esc-buttons">
                        {row.status === 'sent' ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => act(row, 'acknowledged')}
                            disabled={busy}
                          >
                            Acknowledge
                          </button>
                        ) : null}
                        {open ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => act(row, 'resolved')}
                              disabled={busy}
                            >
                              {busy ? 'Saving…' : 'Resolve'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => act(row, 'dismissed')}
                              disabled={busy}
                            >
                              Dismiss
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => act(row, 'sent')}
                            disabled={busy}
                          >
                            Reopen
                          </button>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          ) : (
            <div className="empty">
              {tab === 'open' ? 'No open escalations. Agents are unblocked.' : 'No escalations in this filter.'}
            </div>
          )}
        </State>
      </Page>
    </Shell>
  );
}
