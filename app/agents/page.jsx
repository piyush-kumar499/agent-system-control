'use client';

import { useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Notice, Page, State, StatusBadge, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

// Mirrors the server's eligibility filter so the pickers never offer a model
// that the API would reject (embeddings, speech, image models...).
const NON_CHAT = /embed|whisper|tts|speech|dall-e|image|rerank|moderation|audio|transcribe|guard|safety/i;
const isChat = (model) => model && !NON_CHAT.test(model.modelId || '');

function tokens(value) {
  const n = Number(value || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function AgentCard({ person, teams, providers, models, usage, selected, onToggleSelect, onSaved }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [draft, setDraft] = useState({
    providerId: person.providerId || '',
    modelId: person.modelId || '',
    status: person.status,
    tokenCap: String(person.tokenCap || 0),
  });

  const team = teams?.find((t) => t.id === person.teamId);
  const modelsForProvider = useMemo(
    () => (models || []).filter((m) => m.providerId === draft.providerId && isChat(m)),
    [models, draft.providerId],
  );
  const capPct = usage && usage.cap > 0 ? Math.min(100, Math.round((usage.used / usage.cap) * 100)) : 0;

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await company.updatePerson(person.id, {
        providerId: draft.providerId || null,
        modelId: draft.modelId || null,
        status: draft.status,
        tokenCap: Math.max(0, Math.round(Number(draft.tokenCap) || 0)),
      });
      setOpen(false);
      await onSaved();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleLock = async () => {
    setLockBusy(true);
    setMessage(null);
    try {
      await company.updatePerson(person.id, { locked: !person.locked });
      await onSaved();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLockBusy(false);
    }
  };

  return (
    <div className="agent-card">
      <div className="agent-head">
        <label className="agent-check" title="Select for bulk assignment">
          <input type="checkbox" checked={selected} onChange={() => onToggleSelect(person.id)} />
          <span className="avatar">{person.name.slice(0, 1)}</span>
        </label>
        <span className="agent-name">
          <strong>
            {person.name}
            {person.locked ? (
              <>
                {' '}
                <Badge tone="neutral">Locked</Badge>
              </>
            ) : null}
          </strong>
          <small>
            {team?.name || 'Unassigned'} · {person.subject}
          </small>
        </span>
      </div>
      <div className="row-actions">
        <StatusBadge status={person.status} />
        {person.providerId ? <Badge tone="good">Model set</Badge> : <Badge tone="warn">No model yet</Badge>}
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={toggleLock}
          disabled={lockBusy}
          title="Locked agents are never moved or borrowed from by the Manager."
        >
          {person.locked ? 'Unlock' : 'Lock'}
        </button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setOpen((v) => !v)}>
          {open ? 'Close' : 'Configure'}
        </button>
      </div>
      <p className="agent-role">{person.persona || '—'}</p>

      {usage ? (
        <div className="cap-row" style={{ paddingBottom: 0 }}>
          <div className="cap-top">
            <span className="soft" style={{ fontSize: 12 }}>
              Today
            </span>
            <small>
              {tokens(usage.used)} / {tokens(usage.cap)}
              {usage.estimated ? ' ≈ est.' : ''}
            </small>
          </div>
          <div className={`cap-bar cap-bar--sm${capPct >= 100 ? ' is-full' : capPct >= 80 ? ' is-warn' : ''}`}>
            <i style={{ width: `${capPct}%` }} />
          </div>
        </div>
      ) : null}

      {open ? (
        <div style={{ borderTop: '1px solid var(--ui-line)', paddingTop: 12, marginTop: 4 }}>
          <Field label="Provider">
            <select
              value={draft.providerId}
              onChange={(e) => setDraft({ ...draft, providerId: e.target.value, modelId: '' })}
            >
              <option value="">— none —</option>
              {(providers || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Model" hint="Only chat-capable models under the chosen provider.">
            <select
              value={draft.modelId}
              onChange={(e) => setDraft({ ...draft, modelId: e.target.value })}
              disabled={!draft.providerId}
            >
              <option value="">— none —</option>
              {modelsForProvider.map((m) => (
                <option key={m.id} value={m.modelId}>
                  {m.modelId}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="disabled">Disabled</option>
            </select>
          </Field>
          <Field
            label="Daily token allowance override"
            hint="0 uses the shared allowance. Anything else is floored at 1,000,000."
          >
            <input
              value={draft.tokenCap}
              onChange={(e) => setDraft({ ...draft, tokenCap: e.target.value })}
              inputMode="numeric"
              placeholder="0"
            />
          </Field>
          <div className="row-actions">
            <button type="button" className="btn btn-sm" onClick={save} disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
          {message ? <small className="error">{message}</small> : null}
        </div>
      ) : null}
    </div>
  );
}

export default function AgentsPage() {
  const people = useApi(() => company.people(), []);
  const teams = useApi(() => company.teams(), []);
  const providers = useApi(() => company.providers(), []);
  const capacity = useApi(() => company.capacity(), []);

  const [selected, setSelected] = useState(() => new Set());
  const [bulkDraft, setBulkDraft] = useState({ providerId: '', modelId: '' });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMessage, setBulkMessage] = useState(null);
  const [bulkError, setBulkError] = useState(null);

  const allModels = useMemo(() => (providers.data || []).flatMap((p) => p.models), [providers.data]);
  const bulkModels = useMemo(
    () => allModels.filter((m) => m.providerId === bulkDraft.providerId && isChat(m)),
    [allModels, bulkDraft.providerId],
  );
  const agents = (people.data || []).filter((p) => p.role === 'agent');
  const usageFor = (id) => (capacity.data?.agents || []).find((a) => a.id === id);
  const selectedAgents = agents.filter((a) => selected.has(a.id));

  const toggleSelect = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(agents.map((a) => a.id)));
  const clearSelection = () => setSelected(new Set());

  const assignBulk = async () => {
    if (!selected.size || !bulkDraft.providerId || !bulkDraft.modelId) return;
    setBulkBusy(true);
    setBulkMessage(null);
    setBulkError(null);
    try {
      const result = await company.bulkModel({
        agentIds: [...selected],
        providerId: bulkDraft.providerId,
        modelId: bulkDraft.modelId,
      });
      setBulkMessage(`Assigned ${bulkDraft.modelId} to ${result.updated} agent${result.updated === 1 ? '' : 's'}.`);
      setSelected(new Set());
      await Promise.all([people.reload(), capacity.reload()]);
    } catch (error) {
      setBulkError(error.message);
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <Shell pathname="/agents">
      <Page
        eyebrow="Organisation"
        title="Agents"
        subtitle="The people doing the work. Each one drafts in their subject; the CEO and Manager decide what ships."
        actions={
          <a className="btn btn-ghost" href="/providers">
            Providers &amp; models
          </a>
        }
      >
        <State
          loading={people.loading || providers.loading}
          error={people.error || providers.error}
          onRetry={people.reload}
        >
          {people.data ? (
            <>
              <div className="grid grid-3" style={{ marginBottom: 18 }}>
                <div className="card stat-card">
                  <span className="stat-label">Working agents</span>
                  <strong className="stat">{agents.filter((a) => a.status === 'active').length}</strong>
                  <span className="stat-note">across {(teams.data || []).length} teams</span>
                </div>
                <div className="card stat-card">
                  <span className="stat-label">Wired to a model</span>
                  <strong className="stat">{agents.filter((a) => a.providerId).length}</strong>
                  <span className="stat-note">
                    {agents.filter((a) => a.status === 'paused').length} paused ·{' '}
                    {agents.filter((a) => a.locked).length} locked
                  </span>
                </div>
                <div className="card stat-card">
                  <span className="stat-label">Registered models</span>
                  <strong className="stat">{allModels.length}</strong>
                  <span className="stat-note">{(providers.data || []).length} providers</span>
                </div>
              </div>

              <div className="row-actions" style={{ marginBottom: 12 }}>
                <button type="button" className="btn btn-quiet btn-sm" onClick={selectAll}>
                  Select all agents
                </button>
                {selected.size ? (
                  <button type="button" className="btn btn-quiet btn-sm" onClick={clearSelection}>
                    Clear selection ({selected.size})
                  </button>
                ) : null}
                <span className="soft" style={{ fontSize: 12 }}>
                  Selected agents take one model at once. Locked agents stay put unless you move them yourself.
                </span>
              </div>

              {selected.size ? (
                <div className="bulk-bar">
                  <div className="check">
                    <strong style={{ fontSize: 13 }}>{selected.size} selected</strong>
                  </div>
                  <Field label="Provider">
                    <select
                      value={bulkDraft.providerId}
                      onChange={(e) => setBulkDraft({ providerId: e.target.value, modelId: '' })}
                    >
                      <option value="">Choose provider…</option>
                      {(providers.data || []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Model">
                    <select
                      value={bulkDraft.modelId}
                      onChange={(e) => setBulkDraft({ ...bulkDraft, modelId: e.target.value })}
                      disabled={!bulkDraft.providerId}
                    >
                      <option value="">Choose model…</option>
                      {bulkModels.map((m) => (
                        <option key={m.id} value={m.modelId}>
                          {m.modelId}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <button
                    type="button"
                    className="btn"
                    onClick={assignBulk}
                    disabled={bulkBusy || !bulkDraft.providerId || !bulkDraft.modelId}
                  >
                    {bulkBusy ? 'Assigning…' : `Assign to ${selectedAgents.length}`}
                  </button>
                  <div style={{ flexBasis: '100%' }}>
                    <Notice>{bulkMessage}</Notice>
                    <Notice tone="bad">{bulkError}</Notice>
                  </div>
                </div>
              ) : null}

              <div className="agent-grid">
                {agents.map((person) => (
                  <AgentCard
                    key={person.id}
                    person={person}
                    teams={teams.data}
                    providers={providers.data}
                    models={allModels}
                    usage={usageFor(person.id)}
                    selected={selected.has(person.id)}
                    onToggleSelect={toggleSelect}
                    onSaved={() => Promise.all([people.reload(), capacity.reload()])}
                  />
                ))}
              </div>

              {!agents.length ? (
                <div className="empty">No working agents yet. Run the seed script to create the roster.</div>
              ) : null}
            </>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
