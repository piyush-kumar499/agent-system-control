'use client';

import { useEffect, useRef, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Notice, Page, State, Stat, relativeTime, shortDate, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Prompts & instruction versions.
 *
 * Four prompt-bearing assets are versioned server-side: charter rules, each
 * agent's custom system prompt, the company brief and the built-in system
 * prompt templates (CEO, Manager, editors, writers). Every edit appends a
 * numbered snapshot; restoring an old version also appends a new version, so
 * history is never rewritten. Deleted charter rules keep their history and
 * come back when a version is restored.
 */

const GROUPS = [
  {
    key: 'charter',
    title: 'Charter rules',
    note: 'Standing rules carried into leader and agent prompts.',
  },
  {
    key: 'agent_system_prompt',
    title: 'Agent system prompts',
    note: 'Per-agent instructions stored on the agent record.',
  },
  {
    key: 'company_brief',
    title: 'Company brief',
    note: 'The shared company description from Settings.',
  },
  {
    key: 'base_brain',
    title: 'Base Brain',
    note: 'Shared versioned rules injected into every current and future agent: handoffs, waiting etiquette, queues and detailed image prompts.',
  },
  {
    key: 'prompt_template',
    title: 'Built-in prompt templates',
    note: 'The live system prompts used by company cycle calls.',
  },
];

const TYPE_LABEL = {
  charter: 'Charter rule',
  agent_system_prompt: 'Agent system prompt',
  company_brief: 'Company brief',
  prompt_template: 'Built-in prompt template',
};

function targetKey(target) {
  return target ? target.targetType + ':' + target.targetId : '';
}

function versionLabel(count) {
  const n = Number(count || 0);
  return n + ' version' + (n === 1 ? '' : 's');
}

export default function PromptsPage() {
  const prompts = useApi(() => company.prompts(), []);
  const [selectedKey, setSelectedKey] = useState('');
  const [editorBody, setEditorBody] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const [versionsState, setVersionsState] = useState({ targetKey: '', rows: [], total: 0 });
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState(null);
  const versionSeq = useRef(0);

  const [versionId, setVersionId] = useState('');
  const [versionDetail, setVersionDetail] = useState(null);
  const [versionLoading, setVersionLoading] = useState(false);
  const [versionError, setVersionError] = useState(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState('');

  const data = prompts.data;
  const targets = data?.targets || [];
  const groups = data?.groups || {};
  const selected = targets.find((entry) => targetKey(entry) === selectedKey) || targets[0] || null;
  const selectedType = selected?.targetType || '';
  const selectedId = selected?.targetId || '';
  const selectedVersion = selected?.latestVersion ?? null;
  const currentKey = selectedType && selectedId ? selectedType + ':' + selectedId : '';

  const templates = groups.prompt_template || [];
  const baseBrain = groups.base_brain || [];
  const charter = groups.charter || [];
  const agentPrompts = groups.agent_system_prompt || [];
  const totals = data?.totals || { targets: 0, versions: 0 };
  const baseBrainOverridden = baseBrain.some((entry) => entry.overridden);
  const overriddenCount =
    templates.filter((entry) => entry.overridden).length + (baseBrainOverridden ? 1 : 0);
  const deletedCount = charter.filter((entry) => entry.deleted).length;
  const agentPromptCount = agentPrompts.filter((entry) => entry.hasPrompt).length;

  const flash = (message) => {
    setNotice(message);
    setError('');
  };
  const fail = (err, fallback) => {
    setError(err?.message || fallback);
    setNotice('');
  };

  const loadVersions = async (type, id) => {
    if (!type || !id) {
      setVersionsState({ targetKey: '', rows: [], total: 0 });
      setVersionsLoading(false);
      setVersionsError(null);
      return;
    }
    const key = type + ':' + id;
    const seq = ++versionSeq.current;
    setVersionsLoading(true);
    setVersionsError(null);
    try {
      const result = await company.promptVersions({ targetType: type, targetId: id, limit: 100 });
      if (seq !== versionSeq.current) return;
      setVersionsState({ targetKey: key, rows: result.versions || [], total: result.total || 0 });
    } catch (err) {
      if (seq !== versionSeq.current) return;
      setVersionsError(err);
      setVersionsState({ targetKey: key, rows: [], total: 0 });
    } finally {
      if (seq === versionSeq.current) setVersionsLoading(false);
    }
  };

  useEffect(() => {
    setEditorBody(selected?.body || '');
    setChangeNote('');
    setConfirmReset(false);
    setVersionId('');
    setConfirmRestoreId('');
    if (selectedType && selectedId) {
      loadVersions(selectedType, selectedId);
    } else {
      loadVersions('', '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedType, selectedId, selectedVersion]);

  useEffect(() => {
    if (!versionId) {
      setVersionDetail(null);
      setVersionError(null);
      setVersionLoading(false);
      return undefined;
    }
    let alive = true;
    setVersionDetail(null);
    setVersionError(null);
    setVersionLoading(true);
    company
      .promptVersion(versionId)
      .then((result) => {
        if (alive) setVersionDetail(result);
      })
      .catch((err) => {
        if (alive) setVersionError(err);
      })
      .finally(() => {
        if (alive) setVersionLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [versionId]);

  const refreshAll = async () => {
    await prompts.reload();
    if (selectedType && selectedId) await loadVersions(selectedType, selectedId);
  };

  const selectTarget = (key) => {
    setSelectedKey(key);
    setNotice('');
    setError('');
  };

  const saveCurrent = async (event) => {
    event.preventDefault();
    if (!selected) return;
    if (selected.targetType === 'charter' && selected.deleted) return;
    if (!editorBody.trim()) {
      fail(null, 'Prompt text cannot be empty.');
      return;
    }
    const type = selected.targetType;
    const id = selected.targetId;
    const note = changeNote.trim();
    setBusy('save');
    try {
      if (type === 'prompt_template') {
        await company.savePromptTemplate(id, { body: editorBody, changeNote: note || undefined });
      } else if (type === 'charter') {
        await company.saveCharter(id, { body: editorBody, changeNote: note || undefined });
      } else if (type === 'agent_system_prompt') {
        await company.updatePerson(id, { systemPrompt: editorBody, changeNote: note || undefined });
      } else if (type === 'company_brief') {
        await company.saveSettings({ company_brief: editorBody, changeNote: note || undefined });
      } else {
        throw new Error('Unsupported prompt target.');
      }
      flash(
        'Saved a new version for ' +
          (selected.label || TYPE_LABEL[type] || 'prompt') +
          '.' +
          (type === 'prompt_template'
            ? id === 'base_brain'
              ? ' Every agent picks up the new Base Brain immediately.'
              : ' New cycle calls will use this text.'
            : type === 'company_brief'
              ? ' The new brief is live in Settings.'
              : ''),
      );
      setConfirmReset(false);
      await prompts.reload();
      await loadVersions(type, id);
    } catch (err) {
      fail(err, 'Could not save this prompt version.');
    } finally {
      setBusy('');
    }
  };

  const resetTemplate = async () => {
    if (!selected || selected.targetType !== 'prompt_template') return;
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    const id = selected.targetId;
    const note = changeNote.trim();
    setBusy('reset');
    try {
      const result = await company.resetPromptTemplate(id, { changeNote: note || undefined });
      setConfirmReset(false);
      flash(
        result.reset
          ? 'Reset ' + selected.label + ' to the built-in default. The reset is recorded as a new version.'
          : selected.label + ' was already using the built-in default.',
      );
      await prompts.reload();
      await loadVersions('prompt_template', id);
    } catch (err) {
      fail(err, 'Could not reset the prompt template.');
    } finally {
      setBusy('');
    }
  };

  const restoreVersion = async () => {
    if (!versionDetail) return;
    if (confirmRestoreId !== versionDetail.id) {
      setConfirmRestoreId(versionDetail.id);
      return;
    }
    setBusy('restore');
    try {
      const result = await company.restorePromptVersion(versionDetail.id, {
        changeNote: changeNote.trim() || undefined,
      });
      const newVersion = result.restored?.version;
      flash(
        'Restored version ' +
          result.sourceVersion +
          ' of ' +
          (result.label || versionDetail.label || 'prompt') +
          (newVersion ? ' as version ' + newVersion : '') +
          '. History was kept.',
      );
      setConfirmRestoreId('');
      const type = selectedType || versionDetail.targetType;
      const id = selectedId || versionDetail.targetId;
      await prompts.reload();
      await loadVersions(type, id);
    } catch (err) {
      fail(err, 'Could not restore that version.');
    } finally {
      setBusy('');
    }
  };

  const versionsReady = versionsState.targetKey === currentKey;
  const versionRows = versionsReady ? versionsState.rows : [];

  return (
    <Shell pathname="/prompts">
      <Page
        eyebrow="Setup"
        title="Prompts & instruction versions"
        subtitle="Every instruction the company runs on, with numbered history. Edits append versions, restores append a new version instead of rewriting the past, and deleted charter rules can be recovered from their history."
        actions={
          <>
            {data?.generatedAt ? (
              <span className="soft">Loaded {relativeTime(data.generatedAt)}</span>
            ) : null}
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                setNotice('');
                setError('');
                refreshAll();
              }}
              disabled={prompts.loading}
            >
              Refresh
            </button>
          </>
        }
      >
        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <div className="grid grid-4 ops-stats">
          <Stat label="Prompt targets" value={String(totals.targets)} note="Charter, agents, brief and templates" />
          <Stat label="Stored versions" value={String(totals.versions)} note="Append-only snapshots" />
          <Stat
            label="Template overrides"
            value={String(overriddenCount)}
            note={
              overriddenCount
                ? overriddenCount + ' of ' + (templates.length + baseBrain.length) + ' customized'
                : 'All using built-in defaults'
            }
            tone={overriddenCount ? 'warn' : 'good'}
          />
          <Stat
            label="Deleted rules kept"
            value={String(deletedCount)}
            note={deletedCount ? 'Recoverable from history' : 'No deleted charter history'}
            tone={deletedCount ? 'warn' : 'good'}
          />
        </div>

        <State loading={prompts.loading && !data} error={prompts.error} onRetry={refreshAll}>
          {data ? (
            <div className="prompts-layout">
              <Card
                title="Prompt-bearing assets"
                subtitle="Pick an asset to edit its live text and browse its numbered history."
                className="prompts-side"
              >
                <div className="prompts-groups">
                  {GROUPS.map((group) => {
                    const entries = groups[group.key] || [];
                    return (
                      <section key={group.key} className="prompts-group">
                        <div className="prompts-group-head">
                          <h3>{group.title}</h3>
                          <p>{group.note}</p>
                        </div>
                        {entries.length ? (
                          <div className="prompts-targets">
                            {entries.map((entry) => {
                              const key = targetKey(entry);
                              const active = key === currentKey;
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  className={'prompts-target' + (active ? ' is-active' : '')}
                                  onClick={() => selectTarget(key)}
                                >
                                  <span className="prompts-target-name">
                                    {entry.label || entry.targetId}
                                    {entry.role && entry.role !== 'agent' ? (
                                      <span className="prompts-target-role"> {entry.role}</span>
                                    ) : null}
                                  </span>
                                  <span className="prompts-target-meta">
                                    {entry.deleted ? <Badge tone="bad">deleted</Badge> : null}
                                    {entry.overridden ? <Badge tone="warn">overridden</Badge> : null}
                                    {entry.targetType === 'agent_system_prompt' && !entry.hasPrompt ? (
                                      <Badge tone="neutral">no prompt</Badge>
                                    ) : null}
                                    {entry.targetType === 'charter' && !entry.deleted && entry.enabled === false ? (
                                      <Badge tone="neutral">disabled</Badge>
                                    ) : null}
                                    <span>{versionLabel(entry.versionCount)}</span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="soft prompts-group-empty">None yet.</p>
                        )}
                      </section>
                    );
                  })}
                </div>
                <p className="prompts-side-note">
                  {agentPromptCount} of {agentPrompts.length} agent
                  {agentPrompts.length === 1 ? '' : 's'} have a custom system prompt. Agent prompts are
                  edited here or on the Agents page.
                </p>
              </Card>

              <div className="prompts-main">
                {selected ? (
                  <>
                    <Card className="prompts-current-card">
                      <div className="prompts-current-head">
                        <div>
                          <div className="prompts-title-line">
                            <h3>{selected.label || selected.targetId}</h3>
                            <Badge tone="neutral">
                              {selected.targetId === 'base_brain'
                                ? 'Shared Base Brain'
                                : TYPE_LABEL[selected.targetType] || selected.targetType}
                            </Badge>
                            {selected.deleted ? <Badge tone="bad">deleted</Badge> : null}
                            {selected.overridden ? <Badge tone="warn">overridden</Badge> : null}
                            {selected.latestVersion && !selected.deleted ? (
                              <Badge tone="good">v{selected.latestVersion} current</Badge>
                            ) : null}
                          </div>
                          <p className="prompts-sub">
                            {selected.targetType === 'prompt_template'
                              ? selected.targetId === 'base_brain'
                                ? 'Injected into every current and future agent system prompt before its own instructions. Saving stores an override; resetting restores the built-in default.'
                                : 'Used by the next company cycle call of this kind. Saving stores an override; resetting removes it.'
                              : selected.targetType === 'company_brief'
                                ? 'The shared company description used across leader and agent context.'
                                : selected.targetType === 'agent_system_prompt'
                                  ? 'The custom system prompt stored on this agent record.'
                                  : 'A standing charter rule included in prompts while enabled.'}
                            {selected.latestAt ? ' Last version ' + relativeTime(selected.latestAt) + '.' : ''}
                          </p>
                        </div>
                        {selected.targetType === 'prompt_template' && selected.overridden ? (
                          <div className="prompts-current-actions">
                            <button
                              type="button"
                              className={'btn btn-sm ' + (confirmReset ? 'btn-danger' : 'btn-ghost')}
                              onClick={resetTemplate}
                              disabled={busy === 'reset'}
                            >
                              {busy === 'reset'
                                ? 'Resetting...'
                                : confirmReset
                                  ? 'Confirm reset to default'
                                  : 'Reset to built-in default'}
                            </button>
                            {confirmReset ? (
                              <button
                                type="button"
                                className="btn btn-quiet btn-sm"
                                onClick={() => setConfirmReset(false)}
                                disabled={busy === 'reset'}
                              >
                                Cancel
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      {selected.deleted ? (
                        <Notice tone="warn">
                          This charter rule was deleted. Its history is preserved below; restore a version to
                          recreate the rule with the same id. Until then it is not used in prompts.
                        </Notice>
                      ) : (
                        <form className="prompts-editor" onSubmit={saveCurrent}>
                          <Field
                            label="Current text"
                            hint={
                              selected.targetType === 'prompt_template'
                                ? selected.targetId === 'base_brain'
                                  ? 'Saving changes the shared Base Brain for every current and future agent and appends a version.'
                                  : 'Saving changes the live prompt for future cycle calls and appends a version.'
                                : 'Every save appends a numbered version. Earlier versions stay restorable.'
                            }
                          >
                            <textarea
                              rows={selected.targetType === 'company_brief' ? 10 : 14}
                              value={editorBody}
                              onChange={(event) => setEditorBody(event.target.value)}
                              spellCheck={false}
                            />
                          </Field>
                          <div className="prompts-editor-row">
                            <Field label="Change note" hint="Optional. Shown next to this version and in the audit log.">
                              <input
                                type="text"
                                value={changeNote}
                                maxLength={400}
                                placeholder="e.g. Tighten review checklist"
                                onChange={(event) => setChangeNote(event.target.value)}
                              />
                            </Field>
                            <div className="prompts-editor-actions">
                              <button type="submit" className="btn" disabled={busy === 'save'}>
                                {busy === 'save' ? 'Saving...' : 'Save new version'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-quiet btn-sm"
                                onClick={() => {
                                  setEditorBody(selected.body || '');
                                  setChangeNote('');
                                  setNotice('');
                                  setError('');
                                }}
                                disabled={busy === 'save' || editorBody === (selected.body || '')}
                              >
                                Discard edits
                              </button>
                            </div>
                          </div>
                          <p className="prompts-char-count">
                            {editorBody.length} character{editorBody.length === 1 ? '' : 's'}
                            {selected.latestVersion ? ' | current version v' + selected.latestVersion : ''}
                            {selected.latestActor ? ' by ' + selected.latestActor : ''}
                          </p>
                        </form>
                      )}
                    </Card>

                    <Card
                      title="Version history"
                      subtitle="Newest first. Every entry is a complete snapshot of the text and settings at that point."
                      actions={
                        <button
                          type="button"
                          className="btn btn-quiet btn-sm"
                          onClick={() => loadVersions(selectedType, selectedId)}
                          disabled={versionsLoading}
                        >
                          Reload history
                        </button>
                      }
                    >
                      {versionsError ? <Notice tone="bad">{versionsError.message || 'Could not load version history.'}</Notice> : null}
                      {!versionsReady || versionsLoading ? (
                        <State loading />
                      ) : versionRows.length ? (
                        <div className="prompts-versions">
                          {versionRows.map((version) => {
                            const active = version.id === versionId;
                            const liveVersion = version.isCurrent && !selected.deleted;
                            return (
                              <button
                                key={version.id}
                                type="button"
                                className={'prompts-version' + (active ? ' is-active' : '')}
                                onClick={() => {
                                  setVersionId(active ? '' : version.id);
                                  setConfirmRestoreId('');
                                }}
                              >
                                <span className="prompts-version-head">
                                  <Badge tone={liveVersion ? 'good' : 'neutral'}>v{version.version}</Badge>
                                  {liveVersion ? <Badge tone="good">current</Badge> : null}
                                  <span className="soft">{relativeTime(version.createdAt)}</span>
                                  <span className="soft">{version.actor || 'owner'}</span>
                                </span>
                                {version.changeNote ? (
                                  <span className="prompts-version-note">{version.changeNote}</span>
                                ) : null}
                                <span className="prompts-version-preview">
                                  {version.body
                                    ? version.body.length > 220
                                      ? version.body.slice(0, 220).trimEnd() + '...'
                                      : version.body
                                    : '(empty)'}
                                </span>
                                <span className="prompts-version-id">
                                  {version.label || version.targetId} | {shortDate(version.createdAt)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="empty">
                          No versions are stored for this target yet. Saving an edit (or restoring one later)
                          will create version 1.
                        </div>
                      )}
                    </Card>

                    {versionId ? (
                      <Card
                        title="Version preview"
                        subtitle="The exact text stored in this version. Restoring applies it and appends a new version."
                      >
                        {versionLoading ? <State loading /> : null}
                        {versionError ? <Notice tone="bad">{versionError.message || 'Could not load that version.'}</Notice> : null}
                        {versionDetail ? (
                          <div className="prompts-preview-panel">
                            <div className="prompts-preview-head">
                              <div className="prompts-title-line">
                                <h3>Version {versionDetail.version}</h3>
                                {versionDetail.isCurrent && !selected?.deleted ? (
                                  <Badge tone="good">current</Badge>
                                ) : null}
                                <Badge tone="neutral">{versionDetail.label || versionDetail.targetId}</Badge>
                              </div>
                              <span className="soft">
                                {shortDate(versionDetail.createdAt)} | by {versionDetail.actor || 'owner'}
                              </span>
                            </div>
                            {versionDetail.changeNote ? (
                              <p className="prompts-preview-note">Note: {versionDetail.changeNote}</p>
                            ) : null}
                            <pre className="prompts-preview">{versionDetail.body || '(empty prompt)'}</pre>
                            {versionDetail.targetType === 'charter' && versionDetail.content ? (
                              <div className="prompts-preview-meta">
                                <span>Section: <strong>{versionDetail.content.section || 'custom'}</strong></span>
                                <span>Title: <strong>{versionDetail.content.title || '-'}</strong></span>
                                <span>
                                  Enabled: <strong>{versionDetail.content.enabled ? 'yes' : 'no'}</strong>
                                </span>
                              </div>
                            ) : null}
                            <div className="prompts-preview-actions">
                              {versionDetail.isCurrent && !selected?.deleted ? (
                                <span className="soft">This is already the current version.</span>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className={'btn ' + (confirmRestoreId === versionDetail.id ? 'btn-danger' : '')}
                                    onClick={restoreVersion}
                                    disabled={busy === 'restore'}
                                  >
                                    {busy === 'restore'
                                      ? 'Restoring...'
                                      : confirmRestoreId === versionDetail.id
                                        ? 'Confirm restore'
                                        : 'Restore version ' + versionDetail.version}
                                  </button>
                                  {confirmRestoreId === versionDetail.id ? (
                                    <button
                                      type="button"
                                      className="btn btn-quiet"
                                      onClick={() => setConfirmRestoreId('')}
                                      disabled={busy === 'restore'}
                                    >
                                      Cancel
                                    </button>
                                  ) : null}
                                  <span className="soft">
                                    Restoring appends a new version; nothing in history is erased.
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        ) : null}
                      </Card>
                    ) : versionRows.length ? (
                      <Card>
                        <div className="empty">
                          Select a version above to preview its exact text and restore it.
                        </div>
                      </Card>
                    ) : null}
                  </>
                ) : (
                  <Card>
                    <div className="empty">No prompt-bearing assets are available yet.</div>
                  </Card>
                )}
              </div>
            </div>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
