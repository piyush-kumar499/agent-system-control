'use client';

import { useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Notice, Page, State, StatusBadge, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Owner Responsibilities.
 *
 * The owner assigns concrete, lasting responsibilities to the CEO, Manager
 * and every submanager. Each duty is free text (optionally seeded from the
 * suggested catalog) and is injected into that leader's prompt and chat
 * context so the company keeps doing what it was put in charge of.
 */

const ROLE_LABELS = {
  ceo: 'CEO',
  manager: 'Manager',
  submanager: 'Submanager',
  model_manager: 'Model Quality Submanager',
  operations_manager: 'Operations & Queue Submanager',
};

const ROLE_OPTIONS = ['ceo', 'manager', 'submanager', 'model_manager', 'operations_manager'];

function ResponsibilityItem({ item, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(item.title || '');
  const [body, setBody] = useState(item.body || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const startEdit = () => {
    setTitle(item.title || '');
    setBody(item.body || '');
    setError('');
    setEditing(true);
  };

  const save = async () => {
    if (!title.trim()) {
      setError('A responsibility title is required.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await company.updateResponsibility(item.id, { title: title.trim(), body: body.trim() });
      setEditing(false);
      await onChanged();
    } catch (err) {
      setError(err?.message || 'Could not save this responsibility.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (typeof window !== 'undefined' && !window.confirm(`Remove "${item.title}"?`)) return;
    setBusy(true);
    setError('');
    try {
      await company.deleteResponsibility(item.id);
      await onChanged();
    } catch (err) {
      setError(err?.message || 'Could not remove this responsibility.');
      setBusy(false);
    }
  };

  return (
    <div className={'resp-item' + (editing ? ' is-editing' : '')}>
      <div className="resp-item-head">
        <strong>{item.title}</strong>
        <div className="row-actions">
          <Badge tone={item.source === 'catalog' ? 'good' : 'neutral'}>
            {item.source === 'catalog' ? 'Suggested' : 'Custom'}
          </Badge>
          {!editing ? (
            <button type="button" className="btn btn-quiet btn-sm" onClick={startEdit} disabled={busy}>
              Edit
            </button>
          ) : null}
          <button type="button" className="btn btn-quiet btn-sm" onClick={remove} disabled={busy}>
            {busy && !editing ? 'Removing...' : 'Remove'}
          </button>
        </div>
      </div>
      {editing ? (
        <div className="resp-edit">
          <Field label="Title">
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} />
          </Field>
          <Field label="What exactly are they accountable for?">
            <textarea rows={3} value={body} onChange={(event) => setBody(event.target.value)} maxLength={4000} />
          </Field>
          <div className="row-actions">
            <button type="button" className="btn btn-sm" onClick={save} disabled={busy || !title.trim()}>
              {busy ? 'Saving...' : 'Save'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setEditing(false);
                setError('');
              }}
              disabled={busy}
            >
              Cancel
            </button>
          </div>
          {error ? <Notice tone="bad">{error}</Notice> : null}
        </div>
      ) : item.body ? (
        <p className="resp-item-body">{item.body}</p>
      ) : null}
      {!editing && error ? <Notice tone="bad">{error}</Notice> : null}
    </div>
  );
}

function AddResponsibilityForm({ targets, fixedTarget = null, catalog, onCreated }) {
  const [targetId, setTargetId] = useState(fixedTarget?.id || targets?.[0]?.id || '');
  const [suggestionKey, setSuggestionKey] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [source, setSource] = useState('custom');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const target = fixedTarget || (targets || []).find((entry) => entry.id === targetId) || targets?.[0] || null;
  const targetRole = target?.role || '';

  const groupedTargets = useMemo(() => {
    if (fixedTarget) return [];
    const groups = new Map();
    for (const entry of targets || []) {
      const label = entry.group || 'Assign to';
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(entry);
    }
    return [...groups.entries()];
  }, [targets, fixedTarget]);

  const suggestions = useMemo(
    () => (catalog || []).filter((entry) => !targetRole || entry.role === targetRole),
    [catalog, targetRole],
  );

  const totalSuggestions = (catalog || []).length;

  const applySuggestion = (key) => {
    setSuggestionKey(key);
    const found = (catalog || []).find((entry) => entry.key === key);
    if (found) {
      setTitle(found.title);
      setBody(found.body || '');
      setSource('catalog');
    } else {
      setSource('custom');
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!target) {
      setError('Choose who this responsibility belongs to.');
      return;
    }
    if (!title.trim()) {
      setError('A responsibility title is required.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const row = await company.createResponsibility({
        personId: target.id,
        title: title.trim(),
        body: body.trim(),
        source,
      });
      setTitle('');
      setBody('');
      setSuggestionKey('');
      setSource('custom');
      await onCreated?.(row, target);
    } catch (err) {
      setError(err?.message || 'Could not add this responsibility.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="resp-form" onSubmit={submit}>
      {fixedTarget ? (
        <div className="resp-target-line">
          Assigning to <strong>{fixedTarget.name}</strong>
          <Badge tone="neutral">{fixedTarget.roleLabel}</Badge>
        </div>
      ) : (
        <Field label="Assign to" hint="Pick a leader, or choose a standing role-wide duty.">
          <select
            value={targetId}
            onChange={(event) => {
              setTargetId(event.target.value);
              setSuggestionKey('');
              setSource('custom');
            }}
          >
            {groupedTargets.map(([group, entries]) => (
              <optgroup key={group} label={group}>
                {entries.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
      )}

      <div className="resp-form-grid">
        <Field
          label="Suggested catalog"
          hint={
            suggestions.length
              ? `${suggestions.length} suggestion${suggestions.length === 1 ? '' : 's'} for this role. Picking one fills the text; you can edit it freely.`
              : `${totalSuggestions} suggestions exist for other roles. Write this role's duty free-text.`
          }
        >
          <select value={suggestionKey} onChange={(event) => applySuggestion(event.target.value)}>
            <option value="">Write a custom responsibility...</option>
            {suggestions.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Title" hint="Short, concrete and accountable.">
          <input
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setSuggestionKey('');
              setSource('custom');
            }}
            placeholder="e.g. Own the weekly live quality audit"
            maxLength={200}
          />
        </Field>
      </div>

      <Field label="Details" hint="What should they check, decide or deliver, and how often?">
        <textarea
          rows={2}
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
            setSuggestionKey('');
            setSource('custom');
          }}
          placeholder="Specify the expected outcome, cadence and what to do when something is wrong."
          maxLength={4000}
        />
      </Field>

      <div className="row-actions">
        <button type="submit" className="btn btn-sm" disabled={busy || !title.trim() || !target}>
          {busy ? 'Adding...' : 'Add responsibility'}
        </button>
        {title || body || suggestionKey ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setTitle('');
              setBody('');
              setSuggestionKey('');
              setSource('custom');
              setError('');
            }}
            disabled={busy}
          >
            Clear
          </button>
        ) : null}
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </form>
  );
}

export default function ResponsibilitiesPage() {
  const dashboard = useApi(() => company.responsibilities(), []);
  const [notice, setNotice] = useState('');

  const data = dashboard.data;
  const leaders = data?.leaders || [];
  const roleRows = data?.roleResponsibilities || [];
  const catalog = data?.catalog || [];
  const total = data?.total || 0;

  const targets = useMemo(() => {
    const leaderTargets = leaders.map((leader) => ({
      id: leader.id,
      label: `${leader.name} - ${leader.roleLabel}`,
      name: leader.name,
      role: leader.role,
      roleLabel: leader.roleLabel,
      group: 'Leaders and submanagers',
    }));
    const roleTargets = ROLE_OPTIONS.map((role) => {
      const roleLabel = ROLE_LABELS[role] || role;
      return {
        id: `role:${role}`,
        label: `All ${roleLabel} (role-wide)`,
        name: `All ${roleLabel}`,
        role,
        roleLabel,
        group: 'Standing role-wide duties',
      };
    });
    return [...leaderTargets, ...roleTargets];
  }, [leaders]);

  const roleTargets = useMemo(
    () =>
      ROLE_OPTIONS.map((role) => {
        const roleLabel = ROLE_LABELS[role] || role;
        return {
          id: `role:${role}`,
          label: `${roleLabel} (role-wide)`,
          name: `${roleLabel} (role-wide)`,
          role,
          roleLabel,
        };
      }),
    [],
  );

  const refresh = async () => {
    setNotice('');
    await dashboard.reload();
  };

  const handleCreated = async (row, target) => {
    await dashboard.reload();
    setNotice(
      `Added "${row?.title || 'responsibility'}" to ${target?.name || 'the team'}. It is now part of that leader's prompt and chat context.`,
    );
  };

  return (
    <Shell pathname="/responsibilities">
      <Page
        eyebrow="Company"
        title="Responsibilities"
        subtitle="Tell the CEO, Manager and every submanager what they are accountable for. Assigned duties go into their prompt and chat context so they keep acting on them."
        actions={
          <>
            <a className="btn btn-ghost" href="/ceo">
              CEO
            </a>
            <a className="btn btn-ghost" href="/manager">
              Manager
            </a>
            <a className="btn btn-ghost" href="/agents">
              Agents
            </a>
          </>
        }
      >
        <State loading={dashboard.loading} error={dashboard.error} onRetry={dashboard.reload}>
          {data ? (
            <div className="resp-page">
              <div className="grid grid-3" style={{ marginBottom: 18 }}>
                <div className="card stat-card">
                  <span className="stat-label">Leaders covered</span>
                  <strong className="stat">{leaders.length}</strong>
                  <span className="stat-note">CEO, Manager and submanagers</span>
                </div>
                <div className="card stat-card">
                  <span className="stat-label">Assigned responsibilities</span>
                  <strong className="stat">{total}</strong>
                  <span className="stat-note">
                    {roleRows.length} standing role-wide {roleRows.length === 1 ? 'duty' : 'duties'}
                  </span>
                </div>
                <div className="card stat-card">
                  <span className="stat-label">Suggested catalog</span>
                  <strong className="stat">{catalog.length}</strong>
                  <span className="stat-note">Use a suggestion or write free text</span>
                </div>
              </div>

              {notice ? <Notice tone="ok">{notice}</Notice> : null}

              <Card
                title="Add a responsibility"
                subtitle="Choose a leader or a standing role-wide duty, then write free text or start from the suggested catalog."
              >
                <AddResponsibilityForm
                  targets={targets}
                  catalog={catalog}
                  onCreated={handleCreated}
                />
              </Card>

              <div className="resp-section-head">
                <h2>Leaders and submanagers</h2>
                <p>Each person's assigned responsibilities. Changes apply on their next cycle and chat reply.</p>
              </div>

              <div className="resp-leaders">
                {leaders.length ? (
                  leaders.map((leader) => (
                    <Card
                      key={leader.id}
                      title={leader.name}
                      subtitle={[leader.roleLabel, leader.title, leader.username ? `@${leader.username}` : null]
                        .filter(Boolean)
                        .join(' - ')}
                      actions={<StatusBadge status={leader.status} />}
                    >
                      {leader.responsibilities.length ? (
                        <div className="resp-list">
                          {leader.responsibilities.map((item) => (
                            <ResponsibilityItem key={item.id} item={item} onChanged={refresh} />
                          ))}
                        </div>
                      ) : (
                        <p className="resp-empty">
                          No responsibilities assigned yet. This leader still follows the company charter,
                          but has no owner-assigned duties.
                        </p>
                      )}
                      <div className="resp-inline-add">
                        <AddResponsibilityForm
                          fixedTarget={{
                            id: leader.id,
                            name: leader.name,
                            role: leader.role,
                            roleLabel: leader.roleLabel,
                          }}
                          catalog={catalog}
                          onCreated={handleCreated}
                        />
                      </div>
                    </Card>
                  ))
                ) : (
                  <div className="empty">
                    <strong>No leaders or submanagers found.</strong>
                    <small>Seed or hire the CEO, Manager and team leads, then assign their responsibilities here.</small>
                  </div>
                )}
              </div>

              <div className="resp-section-head">
                <h2>Standing role-wide responsibilities</h2>
                <p>These apply to every person in that role, including future hires and temporary coverage.</p>
              </div>

              <Card
                title="Role-wide duties"
                subtitle="Use these when a duty belongs to the role itself rather than one named person."
              >
                {roleRows.length ? (
                  <div className="resp-list">
                    {roleRows.map((item) => (
                      <ResponsibilityItem key={item.id} item={item} onChanged={refresh} />
                    ))}
                  </div>
                ) : (
                  <p className="resp-empty">No role-wide duties yet.</p>
                )}
                <div className="resp-inline-add">
                  <AddResponsibilityForm
                    targets={roleTargets}
                    catalog={catalog}
                    onCreated={handleCreated}
                  />
                </div>
              </Card>
            </div>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
