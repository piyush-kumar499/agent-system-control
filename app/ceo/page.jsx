'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Notice, Page, State, StatusBadge, money, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

function MessageList({ messages }) {
  if (!messages?.length) return <div className="empty">Nothing said yet.</div>;
  return (
    <div className="thread">
      {messages.map((message) =>
        message.kind === 'private-marker' ? (
          <div key={message.id} className="msg msg--private-marker">
            <div className="msg-body">{message.body}</div>
          </div>
        ) : (
          <div
            key={message.id}
            className={`msg msg--${message.fromRole}${message.toRole === 'owner' ? ' msg--to-owner' : ''}`}
          >
            <div className="msg-head">
              <strong>{message.fromName || message.fromRole}</strong>
              <span>→ {message.toRole || 'everyone'}</span>
              <span>· {relativeTime(message.createdAt)}</span>
            </div>
            <div className="msg-body">{message.body}</div>
          </div>
        ),
      )}
    </div>
  );
}

export default function CeoPage() {
  const leaders = useApi(() => company.leaders(), []);
  const thread = useApi(() => company.thread('ceo-manager'), []);
  const providers = useApi(() => company.providers(), []);
  const budget = useApi(() => company.budget(), []);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [config, setConfig] = useState(null);

  const ceo = leaders.data?.ceo;

  const modelsFor = (providerId) =>
    (providers.data || []).find((p) => p.id === providerId)?.models || [];

  const currentConfig = config || {
    providerId: ceo?.providerId || '',
    modelId: ceo?.modelId || '',
  };

  const saveConfig = async () => {
    setSaveBusy(true);
    setMessage(null);
    try {
      await company.updatePerson(ceo.id, {
        providerId: currentConfig.providerId || null,
        modelId: currentConfig.modelId || null,
      });
      setMessage('CEO provider saved. It now runs on its own key pool, separate from the shared agents.');
      await leaders.reload();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaveBusy(false);
    }
  };

  const send = async () => {
    if (!draft.trim()) return;
    setBusy(true);
    try {
      await company.postThread('ceo-manager', draft.trim());
      setDraft('');
      await thread.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell pathname="/ceo">
      <Page
        eyebrow="Leadership"
        title="Chief Executive"
        subtitle={
          ceo
            ? `${ceo.name} sets direction every hour, guards quality and spend, and reports to you.`
            : 'No CEO configured yet.'
        }
        actions={
          <a className="btn btn-ghost" href="/manager">
            Open Manager
          </a>
        }
      >
        <State loading={leaders.loading} error={leaders.error} onRetry={leaders.reload}>
          {ceo ? (
            <div className="split">
              <div>
                <Card
                  title="CEO ↔ Manager conversation"
                  subtitle="Every direction and reply is recorded here. Nothing is hidden from you."
                >
                  <State loading={thread.loading} error={thread.error} onRetry={thread.reload}>
                    <MessageList messages={thread.data?.messages} />
                    <div className="composer">
                      <textarea
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="Write to the CEO and Manager — they will act on it."
                      />
                      <button type="button" className="btn" onClick={send} disabled={busy || !draft.trim()}>
                        {busy ? 'Sending…' : 'Send'}
                      </button>
                    </div>
                  </State>
                </Card>
              </div>

              <div>
                <Card title="CEO profile">
                  <div className="kv">
                    <div>
                      <span>Name</span>
                      <strong>{ceo.name}</strong>
                    </div>
                    <div>
                      <span>Title</span>
                      <strong>{ceo.title || 'CEO'}</strong>
                    </div>
                    <div>
                      <span>Status</span>
                      <strong>{ceo.status}</strong>
                    </div>
                  </div>
                  <p className="soft" style={{ fontSize: 12.5, marginTop: 12 }}>
                    {ceo.persona}
                  </p>
                </Card>

                <Card
                  title="CEO provider"
                  subtitle="Dedicated key pool. Separate from the shared agent pool so leadership never competes for keys."
                >
                  <Field label="Provider">
                    <select
                      value={currentConfig.providerId}
                      onChange={(e) => setConfig({ providerId: e.target.value, modelId: '' })}
                    >
                      <option value="">— none —</option>
                      {(providers.data || []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Model">
                    <select
                      value={currentConfig.modelId}
                      onChange={(e) => setConfig({ ...currentConfig, modelId: e.target.value })}
                      disabled={!currentConfig.providerId}
                    >
                      <option value="">— none —</option>
                      {modelsFor(currentConfig.providerId).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.modelId}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <button type="button" className="btn btn-sm" onClick={saveConfig} disabled={saveBusy}>
                    {saveBusy ? 'Saving…' : 'Save CEO provider'}
                  </button>
                  <Notice>{message}</Notice>
                </Card>

                <Card title="Budget guard" subtitle={`${budget.data?.month || '—'} · soft cap, agents never stop`}>
                  {budget.data ? (
                    <>
                      <div className={`bar${budget.data.usedPct >= 0.9 ? ' is-warn' : ''}`}>
                        <i style={{ width: `${Math.min(100, Math.round(budget.data.usedPct * 100))}%` }} />
                      </div>
                      <p className="soft" style={{ fontSize: 12.5, marginTop: 8 }}>
                        {money(budget.data.spentUsd, 4)} of {money(budget.data.budgetUsd)} · {money(budget.data.remainingUsd)}{' '}
                        left
                      </p>
                    </>
                  ) : (
                    <p className="soft">Loading budget…</p>
                  )}
                </Card>
              </div>
            </div>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
