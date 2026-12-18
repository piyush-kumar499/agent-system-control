'use client';

import { useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Page, State, StatusBadge, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

function AgentCard({ person, teams, providers, models, onSaved }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [draft, setDraft] = useState({
    providerId: person.providerId || '',
    modelId: person.modelId || '',
    status: person.status,
  });

  const team = teams?.find((t) => t.id === person.teamId);
  const modelsForProvider = useMemo(
    () => (models || []).filter((m) => m.providerId === draft.providerId),
    [models, draft.providerId],
  );

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await company.updatePerson(person.id, {
        providerId: draft.providerId || null,
        modelId: draft.modelId || null,
        status: draft.status,
      });
      setOpen(false);
      await onSaved();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="agent-card">
      <div className="agent-head">
        <span className="avatar">{person.name.slice(0, 1)}</span>
        <span className="agent-name">
          <strong>{person.name}</strong>
          <small>
            {team?.name || 'Unassigned'} · {person.subject}
          </small>
        </span>
      </div>
      <div className="row-actions">
        <StatusBadge status={person.status} />
        {person.providerId ? <Badge tone="good">Model set</Badge> : <Badge tone="warn">No model yet</Badge>}
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setOpen((v) => !v)}>
          {open ? 'Close' : 'Configure'}
        </button>
      </div>
      <p className="agent-role">{person.persona || '—'}</p>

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
          <Field label="Model" hint="Only models registered under the chosen provider.">
            <select
              value={draft.modelId}
              onChange={(e) => setDraft({ ...draft, modelId: e.target.value })}
              disabled={!draft.providerId}
            >
              <option value="">— none —</option>
              {modelsForProvider.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.modelId}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </Field>
          <div className="row-actions">
            <button type="button" className="btn btn-sm" onClick={save} disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            {message ? <small className="error">{message}</small> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function AgentsPage() {
  const people = useApi(() => company.people(), []);
  const teams = useApi(() => company.teams(), []);
  const providers = useApi(() => company.providers(), []);

  const allModels = useMemo(() => (providers.data || []).flatMap((p) => p.models), [providers.data]);
  const agents = (people.data || []).filter((p) => p.role === 'agent');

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
                  <span className="stat-note">the rest run on the built-in simulator</span>
                </div>
                <div className="card stat-card">
                  <span className="stat-label">Registered models</span>
                  <strong className="stat">{allModels.length}</strong>
                  <span className="stat-note">{(providers.data || []).length} providers</span>
                </div>
              </div>

              <div className="agent-grid">
                {agents.map((person) => (
                  <AgentCard
                    key={person.id}
                    person={person}
                    teams={teams.data}
                    providers={providers.data}
                    models={allModels}
                    onSaved={people.reload}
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
