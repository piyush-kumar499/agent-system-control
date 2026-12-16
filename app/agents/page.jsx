'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Page, State } from '@/components/Ui';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

const empty = {
  name: '',
  subject: '',
  persona: '',
  teachingStyle: '',
  tone: '',
  provider: 'mock',
  model: '',
  apiKey: '',
  baseUrl: '',
  lessonsPerDay: 2,
  blogsPerDay: 1,
  dailyCapUsd: 5,
};

export default function AgentsPage() {
  const { data, error, loading, reload } = useLoad('/api/agents');
  const [form, setForm] = useState(empty);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  const change = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  const edit = (agent) => {
    setEditingId(agent.id);
    setForm({
      name: agent.name || '',
      subject: agent.subject || '',
      persona: agent.persona || '',
      teachingStyle: agent.teachingStyle || '',
      tone: agent.tone || '',
      provider: agent.provider || 'mock',
      model: agent.model || '',
      apiKey: '',
      baseUrl: agent.baseUrl || '',
      lessonsPerDay: agent.lessonsPerDay,
      blogsPerDay: agent.blogsPerDay,
      dailyCapUsd: agent.dailyCapUsd,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const reset = () => {
    setEditingId(null);
    setForm(empty);
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setActionError(null);
    try {
      const payload = { ...form };
      if (editingId && !payload.apiKey) delete payload.apiKey;
      if (editingId) await api(`/api/agents/${editingId}`, { method: 'PATCH', body: payload });
      else await api('/api/agents', { method: 'POST', body: payload });
      reset();
      await reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  };

  const act = async (id, action) => {
    setActionError(null);
    try {
      if (action === 'delete') {
        if (!window.confirm('Block this agent? Its courses, blogs and profile will be kept exactly as they are.')) return;
        await api(`/api/agents/${id}`, { method: 'DELETE' });
      } else {
        await api(`/api/agents/${id}/${action}`, { method: 'POST' });
      }
      await reload();
    } catch (err) {
      setActionError(err);
    }
  };

  return (
    <Shell>
      <Page title="Agents" subtitle="Create personas, set models and caps, and block access without deleting content.">
        <State loading={loading} error={error}>
          <Card title={editingId ? 'Edit agent' : 'Add an agent'}>
            <form onSubmit={submit}>
              <div className="form-grid">
                <Field label="Name"><input value={form.name} onChange={change('name')} required /></Field>
                <Field label="Subject"><input value={form.subject} onChange={change('subject')} required /></Field>
                <Field label="Provider">
                  <select value={form.provider} onChange={change('provider')}>
                    <option value="mock">mock (offline testing)</option>
                    <option value="openai">OpenAI</option>
                    <option value="anthropic">Anthropic</option>
                    <option value="gemini">Gemini</option>
                    <option value="generic">generic OpenAI-compatible</option>
                  </select>
                </Field>
                <Field label="Model"><input value={form.model} onChange={change('model')} placeholder="e.g. gpt-4o-mini" /></Field>
                <Field label="Lessons per day"><input type="number" min="0" value={form.lessonsPerDay} onChange={change('lessonsPerDay')} /></Field>
                <Field label="Blogs per day"><input type="number" min="0" value={form.blogsPerDay} onChange={change('blogsPerDay')} /></Field>
                <Field label="Daily cap (USD)"><input type="number" step="0.01" min="0" value={form.dailyCapUsd} onChange={change('dailyCapUsd')} /></Field>
              </div>
              <Field label="Persona"><textarea value={form.persona} onChange={change('persona')} /></Field>
              <div className="form-grid">
                <Field label="Teaching style"><input value={form.teachingStyle} onChange={change('teachingStyle')} /></Field>
                <Field label="Tone"><input value={form.tone} onChange={change('tone')} /></Field>
                <Field label="API key" hint={editingId ? 'Leave blank to keep the existing key.' : 'Stored encrypted; never shown again.'}>
                  <input type="password" value={form.apiKey} onChange={change('apiKey')} autoComplete="off" />
                </Field>
                <Field label="Base URL" hint="Required for the generic provider; optional for the others.">
                  <input value={form.baseUrl} onChange={change('baseUrl')} />
                </Field>
              </div>
              {actionError ? <p className="error">{actionError.message}</p> : null}
              <div className="row-actions" style={{ marginTop: 8 }}>
                <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Create agent'}</button>
                {editingId ? <button type="button" className="btn-ghost" onClick={reset}>Cancel</button> : null}
              </div>
            </form>
          </Card>

          <Card title="All agents">
            <table>
              <thead>
                <tr><th>Agent</th><th>Subject</th><th>Provider</th><th>Cadence</th><th>Cap</th><th>Key</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {(data || []).map((agent) => (
                  <tr key={agent.id}>
                    <td><strong>{agent.name}</strong></td>
                    <td>{agent.subject}</td>
                    <td>{agent.provider}{agent.model ? ` · ${agent.model}` : ''}</td>
                    <td>{agent.lessonsPerDay} lessons / {agent.blogsPerDay} blogs</td>
                    <td>${agent.dailyCapUsd}</td>
                    <td>{agent.apiKeySet ? <Badge tone="good">set</Badge> : <Badge>none</Badge>}</td>
                    <td><Badge tone={agent.status === 'active' ? 'good' : 'warn'}>{agent.status}</Badge></td>
                    <td>
                      <div className="row-actions">
                        <button type="button" onClick={() => edit(agent)}>Edit</button>
                        {agent.status === 'active'
                          ? <button type="button" onClick={() => act(agent.id, 'disable')}>Pause</button>
                          : <button type="button" onClick={() => act(agent.id, 'enable')}>Resume</button>}
                        <button type="button" className="btn-danger" onClick={() => act(agent.id, 'delete')}>Block</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </State>
      </Page>
    </Shell>
  );
}
