'use client';

import { useState } from 'react';
import { Badge, Card, Field, Notice, State, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

function SectionEditor({ section, onChanged }) {
  const [title, setTitle] = useState(section.title);
  const [body, setBody] = useState(section.body);
  const [enabled, setEnabled] = useState(section.enabled);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const dirty =
    title !== section.title || body !== section.body || enabled !== section.enabled;

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await company.saveCharter(section.id, { title, body, enabled });
      setMessage('Saved — the next prompt carries this rule.');
      await onChanged();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete the rule “${section.title}”?`)) return;
    setBusy(true);
    setMessage(null);
    try {
      await company.deleteCharter(section.id);
      await onChanged();
    } catch (error) {
      setMessage(error.message);
      setBusy(false);
    }
  };

  return (
    <div className="charter-section">
      <div className="charter-head">
        <Field label="Section title">
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <label className="check">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span>Injected into prompts</span>
        </label>
      </div>
      <Field label="Rule text" hint="Plain language. Everyone receives the shared sections; leaders also get their own.">
        <textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <div className="row-actions">
        <Badge tone="neutral">{section.section}</Badge>
        <button type="button" className="btn btn-sm" onClick={save} disabled={busy || !dirty}>
          {busy ? 'Saving…' : 'Save rule'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={remove} disabled={busy}>
          Delete
        </button>
        {message ? <small className="soft">{message}</small> : null}
      </div>
    </div>
  );
}

export default function CharterEditor() {
  const charter = useApi(() => company.charter(), []);
  const [draft, setDraft] = useState({ title: '', body: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await company.createCharter({ title: draft.title, body: draft.body });
      setDraft({ title: '', body: '' });
      await charter.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Charter & rules"
      subtitle="Binding regulations. Injected into every CEO, Manager and agent prompt, and checked by the CEO each cycle."
    >
      <State loading={charter.loading} error={charter.error} onRetry={charter.reload}>
        {charter.data?.length ? (
          <div className="charter-list">
            {charter.data.map((section) => (
              <SectionEditor key={section.id} section={section} onChanged={charter.reload} />
            ))}
          </div>
        ) : (
          <p className="soft">No charter sections yet. Add the first rule below.</p>
        )}

        <hr className="divider" />
        <div className="form-grid">
          <Field label="New rule title">
            <input
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="e.g. Response times"
            />
          </Field>
        </div>
        <Field label="Rule text">
          <textarea
            rows={3}
            value={draft.body}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            placeholder="Write the rule in plain language."
          />
        </Field>
        <div className="row-actions">
          <button type="button" className="btn btn-sm" onClick={add} disabled={busy || !draft.title}>
            {busy ? 'Adding…' : 'Add rule'}
          </button>
          <Notice tone="bad">{error}</Notice>
        </div>
      </State>
    </Card>
  );
}
