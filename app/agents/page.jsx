'use client';

import { useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Field, Notice, Page, State, StatusBadge, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

// Mirrors the server's eligibility filter so the pickers never offer a model
// that the API would reject (embeddings, speech, image models...).
const NON_CHAT = /embed|whisper|tts|speech|dall-e|image|rerank|moderation|audio|transcribe|guard|safety/i;
const isChat = (model) => model && !NON_CHAT.test(model.modelId || '');

// Mirrors the server's isImageTeam(): any agent on the Image Generation team
// holds an image model, so its pickers read the dedicated image registry.
const IMAGE_TEAM_SLUGS = new Set(['image-generation', 'image-generation-team', 'image-team']);
function isImageTeam(team) {
  if (!team) return false;
  const slug = String(team.slug || '').trim().toLowerCase();
  if (IMAGE_TEAM_SLUGS.has(slug)) return true;
  const name = String(team.name || '').trim().toLowerCase();
  return /^image generation( team)?$/.test(name) || name === 'image team';
}

function tokens(value) {
  const n = Number(value || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

const AGENT_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'paused', label: 'Paused' },
  { key: 'disabled', label: 'Disabled' },
  { key: 'unassigned', label: 'Unassigned' },
  { key: 'no-model', label: 'No model' },
  { key: 'pinned', label: 'Pinned' },
];

const AGENT_FILTER_TEST = {
  all: () => true,
  active: (agent) => agent.status === 'active',
  paused: (agent) => agent.status === 'paused',
  disabled: (agent) => agent.status === 'disabled',
  unassigned: (agent) => !agent.teamId,
  'no-model': (agent) => !agent.providerId,
  pinned: (agent) => Boolean(agent.modelPin),
};

function AgentCard({ person, teams, providers, models, imageProviders, usage, selected, onToggleSelect, onSaved }) {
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
  const [teamId, setTeamId] = useState(person.teamId || '');
  const [autoState, setAutoState] = useState(null);
  const [stateLoading, setStateLoading] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setStateLoading(true);
    company
      .modelState(person.id)
      .then((result) => {
        if (alive) setAutoState(result);
      })
      .catch(() => {
        if (alive) setAutoState(null);
      })
      .finally(() => {
        if (alive) setStateLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, person.id, person.providerId, person.modelId, person.modelPin, person.modelBlocked]);

  const team = teams?.find((t) => t.id === person.teamId);
  const imageAgent = isImageTeam(team);
  const providerChoices = imageAgent ? imageProviders || [] : providers || [];
  const modelsForProvider = useMemo(
    () =>
      imageAgent
        ? ((imageProviders || []).find((p) => p.id === draft.providerId)?.models || [])
        : (models || []).filter((m) => {
            if (m.providerId !== draft.providerId || !isChat(m)) return false;
            if (!m.isPaid) return true;
            const provider = (providers || []).find((p) => p.id === m.providerId);
            return Boolean(provider?.paidEnabled);
          }),
    [models, providers, imageProviders, imageAgent, draft.providerId],
  );
  const capPct = usage && usage.cap > 0 ? Math.min(100, Math.round((usage.used / usage.cap) * 100)) : 0;

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await company.updatePerson(person.id, {
        // Image agents are bound to their own provider (one agent per
        // provider, auto-created) — no provider/model selection for them,
        // and saving must never overwrite that binding.
        ...(imageAgent
          ? {}
          : { providerId: draft.providerId || null, modelId: draft.modelId || null }),
        status: draft.status,
        tokenCap: Math.max(0, Math.round(Number(draft.tokenCap) || 0)),
      });
      if (teamId && teamId !== (person.teamId || '')) {
        await company.transferPerson(person.id, { teamId });
      }
      setOpen(false);
      await onSaved();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const togglePolicy = async (field) => {
    setLockBusy(true);
    setMessage(null);
    try {
      await company.setModelPolicy(person.id, { [field]: !person[field] });
      await onSaved();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLockBusy(false);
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
            {person.modelPin ? (
              <>
                {' '}
                <Badge tone="good">Pinned</Badge>
              </>
            ) : null}
            {person.modelBlocked ? (
              <>
                {' '}
                <Badge tone="warn">Auto frozen</Badge>
              </>
            ) : null}
          </strong>
          <small>
            {team?.name || 'Unassigned'} · {person.subject}
          </small>
        </span>
      </div>
      <div className="agent-badges">
        <StatusBadge status={person.status} />
        {person.providerId ? <Badge tone="good">Model set</Badge> : <Badge tone="warn">No model yet</Badge>}
      </div>
      <div className="row-actions">
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => togglePolicy('modelPin')}
          disabled={lockBusy}
          title="Pinned agents keep this model; the sub-managers still store backups for runtime fallback."
        >
          {person.modelPin ? 'Unpin' : 'Pin model'}
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => togglePolicy('modelBlocked')}
          disabled={lockBusy}
          title="Freeze automatic model changes and backup rebuilds for this agent."
        >
          {person.modelBlocked ? 'Unfreeze auto' : 'Freeze auto'}
        </button>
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
          {imageAgent ? (
            <p className="soft" style={{ fontSize: 12, margin: '0 0 12px' }}>
              Image agent — bound to its own provider automatically (one agent per provider).
              Add or remove providers on the Providers page; this agent follows.
            </p>
          ) : (
            <>
              <Field label="Provider">
                <select
                  value={draft.providerId}
                  onChange={(e) => setDraft({ ...draft, providerId: e.target.value, modelId: '' })}
                >
                  <option value="">— none —</option>
                  {providerChoices.map((p) => (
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
            </>
          )}
          <Field label="Status">
            <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="disabled">Disabled</option>
            </select>
          </Field>
          <Field label="Team" hint="Moving teams updates the agent's reporting line.">
            <select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">— unassigned —</option>
              {(teams || []).map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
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
          <div className="model-auto-state" style={{ marginBottom: 12 }}>
            <p className="soft" style={{ fontSize: 12, margin: '0 0 6px' }}>
              Automatic assignment:{' '}
              <strong>
                {person.modelBlocked
                  ? 'frozen (blocked)'
                  : person.modelPin
                    ? 'frozen (pinned)'
                    : person.locked
                      ? 'frozen (locked)'
                      : 'active'}
              </strong>
              {autoState ? ` · difficulty ${Number(autoState.difficulty || 0).toFixed(2)}` : ''}
            </p>
            {stateLoading ? (
              <small className="soft">Loading backups…</small>
            ) : autoState ? (
              <>
                <small className="soft" style={{ display: 'block', marginBottom: 4 }}>
                  Ranked runtime backups
                </small>
                {autoState.backups?.length ? (
                  <div className="row-actions" style={{ marginBottom: 8 }}>
                    {autoState.backups.map((backup) => (
                      <span key={backup.id} title={`Rank ${backup.rank + 1} · score ${backup.score}`}>
                        <Badge tone="neutral">
                          #{backup.rank + 1} {backup.modelId} · {Number(backup.score || 0).toFixed(0)}
                        </Badge>
                      </span>
                    ))}
                  </div>
                ) : (
                  <small className="soft" style={{ display: 'block', marginBottom: 8 }}>
                    No backups yet (evaluated chat models are needed).
                  </small>
                )}
                {autoState.assignments?.length ? (
                  <>
                    <small className="soft" style={{ display: 'block', marginBottom: 4 }}>
                      Recent assignment changes
                    </small>
                    <ul style={{ margin: '0 0 8px', paddingLeft: 16, fontSize: 12 }}>
                      {autoState.assignments.slice(0, 4).map((entry) => (
                        <li key={entry.id} className="soft">
                          {entry.kind === 'manual' ? 'Manual' : 'Auto'}: {entry.fromModelId || '—'} →{' '}
                          <strong>{entry.toModelId}</strong> by {entry.actor || 'sub-manager'}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </>
            ) : null}
          </div>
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
  const imageProviders = useApi(() => company.imageProviders(), []);
  const capacity = useApi(() => company.capacity(), []);

  const [selected, setSelected] = useState(() => new Set());
  const [bulkDraft, setBulkDraft] = useState({ providerId: '', modelId: '' });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMessage, setBulkMessage] = useState(null);
  const [bulkError, setBulkError] = useState(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [showHire, setShowHire] = useState(false);
  const [hireBusy, setHireBusy] = useState(false);
  const [hireMessage, setHireMessage] = useState(null);
  const [hireError, setHireError] = useState(null);
  const [hire, setHire] = useState({
    name: '',
    subject: '',
    role: 'agent',
    team: '',
    persona: '',
    creatorId: '',
  });

  const hireAgent = async (event) => {
    event.preventDefault();
    if (!hire.name.trim()) return;
    setHireBusy(true);
    setHireMessage(null);
    setHireError(null);
    try {
      await company.hirePerson({
        name: hire.name.trim(),
        subject: hire.subject.trim() || 'General',
        role: hire.role,
        team: hire.team || null,
        persona: hire.persona.trim(),
        creatorId: hire.creatorId || null,
      });
      setHireMessage(`${hire.name.trim()} joined the company and inherits the selected leader's model where available.`);
      setHire({ name: '', subject: '', role: 'agent', team: '', persona: '', creatorId: '' });
      await Promise.all([people.reload(), teams.reload()]);
    } catch (error) {
      setHireError(error.message);
    } finally {
      setHireBusy(false);
    }
  };

  const allModels = useMemo(() => (providers.data || []).flatMap((p) => p.models), [providers.data]);
  // Bulk assignment is for chat agents only: image agents are bound to
  // their own provider automatically, so image providers never appear here.
  const bulkProviders = providers.data || [];
  const bulkModels = useMemo(
    () =>
      (providers.data || [])
        .filter((p) => p.id === bulkDraft.providerId)
        .flatMap((p) => (p.models || []).filter((m) => isChat(m) && (!m.isPaid || p.paidEnabled))),
    [providers.data, bulkDraft.providerId],
  );
  const agents = useMemo(
    () => (people.data || []).filter((p) => p.role === 'agent'),
    [people.data],
  );
  const teamNames = useMemo(
    () => new Map((teams.data || []).map((team) => [team.id, team.name])),
    [teams.data],
  );
  const searchQuery = search.trim().toLowerCase();
  const searchMatched = useMemo(() => {
    if (!searchQuery) return agents;
    return agents.filter((person) => {
      const haystack = [
        person.name,
        person.username ? `@${person.username}` : '',
        person.subject,
        person.title,
        person.persona,
        teamNames.get(person.teamId) || '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(searchQuery);
    });
  }, [agents, searchQuery, teamNames]);
  const filteredAgents = useMemo(
    () => searchMatched.filter(AGENT_FILTER_TEST[filter] || AGENT_FILTER_TEST.all),
    [searchMatched, filter],
  );
  const filterCounts = useMemo(
    () =>
      Object.fromEntries(
        AGENT_FILTERS.map((entry) => [
          entry.key,
          searchMatched.filter(AGENT_FILTER_TEST[entry.key]).length,
        ]),
      ),
    [searchMatched],
  );
  const filtersActive = Boolean(searchQuery) || filter !== 'all';
  const usageFor = (id) => (capacity.data?.agents || []).find((a) => a.id === id);
  const selectedAgents = agents.filter((a) => selected.has(a.id));

  const clearFilters = () => {
    setSearch('');
    setFilter('all');
  };

  const toggleSelect = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(filteredAgents.map((a) => a.id)));
  const clearSelection = () => setSelected(new Set());

  const assignBulk = async () => {
    if (!selected.size || !bulkDraft.providerId || !bulkDraft.modelId) return;
    setBulkBusy(true);
    setBulkMessage(null);
    setBulkError(null);
    try {
      const teamById = new Map((teams.data || []).map((team) => [team.id, team]));
      const chatAgentIds = [...selected].filter(
        (id) => !isImageTeam(teamById.get(agents.find((a) => a.id === id)?.teamId)),
      );
      if (!chatAgentIds.length) {
        setBulkError('Image agents follow their own provider automatically — nothing to assign.');
        return;
      }
      const result = await company.bulkModel({
        agentIds: chatAgentIds,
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
          <>
            <a className="btn btn-ghost" href="/teams">
              Teams
            </a>
            <button type="button" className="btn btn-ghost" onClick={() => setShowHire((v) => !v)}>
              {showHire ? 'Close hire form' : 'Hire agent'}
            </button>
            <a className="btn btn-ghost" href="/providers">
              Providers &amp; models
            </a>
          </>
        }
      >
        <RangeStatsBar sections={['tasks','spend']} />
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

              <Card className="agent-filter-card">
                <div className="agent-filter-bar">
                  <input
                    type="search"
                    className="agent-filter-search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search agents by name, @username, subject, team or persona..."
                    aria-label="Search agents"
                  />
                  <div className="agent-filter-chips" role="group" aria-label="Filter agents">
                    {AGENT_FILTERS.map((entry) => (
                      <button
                        key={entry.key}
                        type="button"
                        className={'search-chip' + (filter === entry.key ? ' is-active' : '')}
                        onClick={() => setFilter(entry.key)}
                        aria-pressed={filter === entry.key}
                      >
                        {entry.label}
                        <span className="agent-filter-count">{filterCounts[entry.key] || 0}</span>
                      </button>
                    ))}
                  </div>
                  {filtersActive ? (
                    <button type="button" className="btn btn-quiet btn-sm" onClick={clearFilters}>
                      Clear filters
                    </button>
                  ) : null}
                </div>
                <p className="agent-filter-summary">
                  Showing {filteredAgents.length} of {agents.length} agents
                  {searchQuery ? ` matching "${search.trim()}"` : ''}.
                </p>
              </Card>

              <div className="row-actions" style={{ marginBottom: 12 }}>
                <button type="button" className="btn btn-quiet btn-sm" onClick={selectAll}>
                  Select all shown ({filteredAgents.length})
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
                      {bulkProviders.map((p) => (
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

              {showHire ? (
                <Card
                  title="Hire an agent"
                  subtitle="Adds a person to the roster. They work through the same CEO -> Manager -> team cycle as everyone else."
                >
                  <form className="ops-form" onSubmit={hireAgent}>
                    <div className="form-grid">
                      <Field label="Name">
                        <input
                          value={hire.name}
                          onChange={(e) => setHire({ ...hire, name: e.target.value })}
                          placeholder="e.g. Maya Chen"
                        />
                      </Field>
                      <Field label="Role">
                        <select value={hire.role} onChange={(e) => setHire({ ...hire, role: e.target.value })}>
                          <option value="agent">Agent</option>
                          <option value="submanager">Team lead</option>
                        </select>
                      </Field>
                      <Field label="Subject">
                        <input
                          value={hire.subject}
                          onChange={(e) => setHire({ ...hire, subject: e.target.value })}
                          placeholder="Data Science"
                        />
                      </Field>
                      <Field label="Team">
                        <select value={hire.team} onChange={(e) => setHire({ ...hire, team: e.target.value })}>
                          <option value="">Unassigned</option>
                          {(teams.data || []).map((team) => (
                            <option key={team.id} value={team.id}>
                              {team.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Inherit model from">
                        <select
                          value={hire.creatorId}
                          onChange={(e) => setHire({ ...hire, creatorId: e.target.value })}
                        >
                          <option value="">Default (mock)</option>
                          {(people.data || [])
                            .filter((person) => person.role !== 'agent')
                            .map((person) => (
                              <option key={person.id} value={person.id}>
                                {person.name} ({person.title || person.role})
                              </option>
                            ))}
                        </select>
                      </Field>
                    </div>
                    <Field label="Persona / focus">
                      <textarea
                        rows={2}
                        value={hire.persona}
                        onChange={(e) => setHire({ ...hire, persona: e.target.value })}
                        placeholder="Practical, beginner-friendly instructor focused on real projects."
                      />
                    </Field>
                    <div className="row-actions">
                      <button type="submit" className="btn" disabled={hireBusy || !hire.name.trim()}>
                        {hireBusy ? 'Hiring...' : 'Hire agent'}
                      </button>
                    </div>
                    <Notice>{hireMessage}</Notice>
                    <Notice tone="bad">{hireError}</Notice>
                  </form>
                </Card>
              ) : null}

              {filteredAgents.length ? (
                <div className="agent-grid">
                  {filteredAgents.map((person) => (
                    <AgentCard
                      key={person.id}
                      person={person}
                      teams={teams.data}
                      providers={providers.data}
                      models={allModels}
                      imageProviders={imageProviders.data}
                      usage={usageFor(person.id)}
                      selected={selected.has(person.id)}
                      onToggleSelect={toggleSelect}
                      onSaved={() => Promise.all([people.reload(), capacity.reload()])}
                    />
                  ))}
                </div>
              ) : null}

              {!agents.length ? (
                <div className="empty">No working agents yet. Run the seed script to create the roster.</div>
              ) : !filteredAgents.length ? (
                <div className="empty">
                  <strong>No agents match the current search and filters.</strong>
                  <small>Try a different name, username, subject or team, or clear the filters.</small>
                  {filtersActive ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
                      Clear search and filters
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
