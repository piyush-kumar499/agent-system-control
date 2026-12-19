'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Notice, Page, Stat, State, StatusBadge, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

function TeamCard({ team, teams, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: team.name, mission: team.mission || '', focus: team.focus || '' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);

  const save = async () => {
    setBusy('save');
    setError(null);
    try {
      await company.updateTeam(team.id, draft);
      setEditing(false);
      await onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const move = async (memberId, teamId) => {
    if (!teamId) return;
    setBusy(memberId);
    setError(null);
    try {
      await company.transferPerson(memberId, { teamId });
      await onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const lead = team.members.find((member) => member.role === 'submanager');

  return (
    <Card
      title={editing ? undefined : team.name}
      subtitle={editing ? undefined : team.mission}
      actions={
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEditing((v) => !v)}>
          {editing ? 'Cancel' : 'Edit'}
        </button>
      }
    >
      {editing ? (
        <div className="ops-form">
          <Field label="Team name">
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </Field>
          <Field label="Mission">
            <textarea rows={2} value={draft.mission} onChange={(e) => setDraft({ ...draft, mission: e.target.value })} />
          </Field>
          <Field label="Focus">
            <input value={draft.focus} onChange={(e) => setDraft({ ...draft, focus: e.target.value })} />
          </Field>
          <div className="row-actions">
            <button type="button" className="btn btn-sm" onClick={save} disabled={busy === 'save'}>
              {busy === 'save' ? 'Saving...' : 'Save team'}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="kv" style={{ marginBottom: 14 }}>
            <div>
              <span>Focus</span>
              <strong style={{ fontSize: 12.5 }}>{team.focus || '-'}</strong>
            </div>
            <div>
              <span>People</span>
              <strong>{team.members.length}</strong>
            </div>
            <div>
              <span>Lead</span>
              <strong style={{ fontSize: 12.5 }}>{lead?.name || 'Unassigned'}</strong>
            </div>
          </div>
          <ul className="listing">
            {team.members.map((member) => (
              <li key={member.id}>
                <span className="listing-main">
                  <strong>{member.name}</strong>
                  <small>
                    {member.title || member.subject}
                    {member.role === 'submanager' ? ' - team lead' : ''}
                  </small>
                </span>
                <span className="row-actions">
                  <StatusBadge status={member.status} />
                  <select
                    className="ops-move"
                    value=""
                    disabled={busy === member.id || teams.length < 2}
                    onChange={(e) => move(member.id, e.target.value)}
                    title="Move to another team"
                  >
                    <option value="">Move...</option>
                    {teams
                      .filter((other) => other.id !== team.id)
                      .map((other) => (
                        <option key={other.id} value={other.id}>
                          {other.name}
                        </option>
                      ))}
                  </select>
                </span>
              </li>
            ))}
            {!team.members.length ? (
              <li>
                <span className="soft">No one assigned yet.</span>
              </li>
            ) : null}
          </ul>
        </>
      )}
      <Notice tone="bad">{error}</Notice>
    </Card>
  );
}

export default function TeamsPage() {
  const teams = useApi(() => company.teams(), []);
  const providers = useApi(() => company.providers(), []);
  const people = useApi(() => company.people(), []);
  const [form, setForm] = useState({ name: '', mission: '', focus: '' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const teamList = teams.data || [];
  const activePeople = (people.data || []).filter((person) => person.role === 'agent' && person.status === 'active');
  const leads = (people.data || []).filter((person) => person.role === 'submanager' && person.status === 'active');

  const create = async (event) => {
    event.preventDefault();
    if (!form.name.trim()) return;
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      await company.createTeam({
        name: form.name.trim(),
        mission: form.mission.trim(),
        focus: form.focus.trim(),
        room: 'team-room',
      });
      setMessage(`Team "${form.name.trim()}" created. The Manager can now assign agents to it.`);
      setForm({ name: '', mission: '', focus: '' });
      await teams.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell pathname="/teams">
      <Page
        eyebrow="Organisation"
        title="Teams"
        subtitle="Create teams, update missions, and move people between teams. The CEO and Manager can also restructure teams autonomously within budget."
        actions={
          <>
            <a className="btn btn-ghost" href="/agents">
              Manage agents
            </a>
            <a className="btn btn-ghost" href="/research">
              Research team
            </a>
          </>
        }
      >
        <div className="grid grid-4 ops-stats">
          <Stat label="Teams" value={teamList.length} note="active departments" />
          <Stat label="Working agents" value={activePeople.length} note={`${leads.length} team lead${leads.length === 1 ? '' : 's'}`} />
          <Stat
            label="Assigned"
            value={teamList.reduce((sum, team) => sum + team.members.length, 0)}
            note="people on teams"
          />
          <Stat
            label="Empty teams"
            value={teamList.filter((team) => !team.members.length).length}
            note="need staffing"
            tone={teamList.some((team) => !team.members.length) ? 'warn' : undefined}
          />
        </div>

        <State loading={teams.loading} error={teams.error} onRetry={teams.reload}>
          {teamList.length ? (
            <div className="grid grid-2 ops-layout">
              {teamList.map((team) => (
                <TeamCard key={team.id} team={team} teams={teamList} onSaved={async () => {
                  await Promise.all([teams.reload(), people.reload()]);
                }} />
              ))}
            </div>
          ) : (
            <Card>
              <div className="empty">No teams yet. Create the first team below.</div>
            </Card>
          )}
        </State>

        <div className="split ops-layout">
          <Card title="Create a team" subtitle="Useful when the company grows a new subject or function.">
            <form className="ops-form" onSubmit={create}>
              <Field label="Team name">
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. AI & Data Science"
                />
              </Field>
              <div className="form-grid">
                <Field label="Mission">
                  <textarea
                    rows={2}
                    value={form.mission}
                    onChange={(e) => setForm({ ...form, mission: e.target.value })}
                    placeholder="What this team owns and why it matters."
                  />
                </Field>
                <Field label="Focus">
                  <input
                    value={form.focus}
                    onChange={(e) => setForm({ ...form, focus: e.target.value })}
                    placeholder="Weekly practical AI projects"
                  />
                </Field>
              </div>
              <div className="row-actions">
                <button type="submit" className="btn" disabled={busy || !form.name.trim()}>
                  {busy ? 'Creating...' : 'Create team'}
                </button>
              </div>
              <Notice>{message}</Notice>
              <Notice tone="bad">{error}</Notice>
            </form>
          </Card>

          <Card
            title="Provider coverage"
            subtitle="Every provider registered for the company. Agents pick a model from this list only."
          >
            <State loading={providers.loading} error={providers.error} onRetry={providers.reload}>
              {providers.data?.length ? (
                <ul className="listing">
                  {providers.data.map((provider) => (
                    <li key={provider.id}>
                      <span className="listing-main">
                        <strong>{provider.name}</strong>
                        <small>
                          {provider.kind}
                          {provider.baseUrl ? ` - ${provider.baseUrl}` : ''}
                        </small>
                      </span>
                      <span className="row-actions">
                        <Badge tone={provider.keys.length ? 'good' : 'warn'}>
                          {provider.keys.length} key{provider.keys.length === 1 ? '' : 's'}
                        </Badge>
                        <Badge tone="neutral">{provider.models.length} models</Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="empty">
                  No providers yet.{' '}
                  <a href="/providers" className="btn btn-ghost btn-sm">
                    Add the first provider
                  </a>
                </div>
              )}
            </State>
          </Card>
        </div>
      </Page>
    </Shell>
  );
}
