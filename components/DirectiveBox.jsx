'use client';

import { useState } from 'react';
import { Badge, Card, Field, Notice, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

const STATUS_TONE = { open: 'warn', working: 'neutral', blocked: 'bad', done: 'good', withdrawn: 'neutral', dismissed: 'neutral' };

export default function DirectiveBox() {
  const directives = useApi(() => company.directives(), []);
  const [kind, setKind] = useState('task');
  const [target, setTarget] = useState('ceo');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState('3');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const submit = async () => {
    if (!title.trim()) return;
    setBusy('create');
    setMessage(null);
    setError(null);
    try {
      await company.createDirective({ kind, target, title: title.trim(), body: body.trim(), priority: Number(priority) });
      setTitle('');
      setBody('');
      setMessage(kind === 'policy' ? 'Policy saved. It stays in effect until you withdraw it.' : 'Task sent. The CEO and Manager will act on it this cycle.');
      await directives.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const setStatus = async (id, status) => {
    setBusy(id);
    setError(null);
    try {
      await company.updateDirective(id, { status });
      await directives.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const rows = directives.data || [];
  const open = rows.filter((d) => d.status === 'open' || d.status === 'working' || d.status === 'blocked');
  const closed = rows.filter((d) => !open.includes(d));

  return (
    <Card
      title="Tell the company what to do"
      subtitle="A one-off task or a standing policy, sent to the CEO or straight to the Manager."
    >
      <div className="directive-form">
        <div className="form-grid">
          <Field label="Type" hint="Task closes when it ships. Policy stays in force.">
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="task">Task — one-off</option>
              <option value="policy">Policy — standing rule</option>
            </select>
          </Field>
          <Field label="Send to">
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="ceo">CEO</option>
              <option value="manager">Manager</option>
            </select>
          </Field>
          <Field label="Priority">
            <select value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="5">5 — urgent</option>
              <option value="4">4 — high</option>
              <option value="3">3 — normal</option>
              <option value="2">2 — low</option>
            </select>
          </Field>
        </div>
        <Field label="Directive">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Publish two beginner Python lessons this week"
          />
        </Field>
        <Field label="Details (optional)">
          <textarea
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Anything the CEO or Manager needs to know: angle, audience, deadline, what to avoid."
          />
        </Field>
        <div className="row-actions">
          <button type="button" className="btn btn-sm" onClick={submit} disabled={busy === 'create' || !title.trim()}>
            {busy === 'create' ? 'Sending…' : 'Send directive'}
          </button>
          <Notice>{message}</Notice>
          <Notice tone="bad">{error}</Notice>
        </div>
      </div>

      {rows.length ? (
        <div className="directive-list">
          {[...open, ...closed].map((directive) => (
            <div className="directive" key={directive.id}>
              <div className="directive-main">
                <strong>{directive.title}</strong>
                {directive.body ? <p>{directive.body}</p> : null}
                {directive.plan ? (
                  <div className="directive-plan">
                    <span>CEO plan</span>
                    <p>{directive.plan}</p>
                  </div>
                ) : null}
                <div className="directive-meta">
                  <Badge tone={directive.kind === 'policy' ? 'warn' : 'neutral'}>{directive.kind}</Badge>
                  <Badge tone="neutral">→ {directive.target}</Badge>
                  <Badge tone={STATUS_TONE[directive.status] || 'neutral'}>{directive.status}</Badge>
                  <Badge tone="neutral">P{directive.priority}</Badge>
                  {directive.decisionNote ? <small className="soft">{directive.decisionNote}</small> : null}
                </div>
              </div>
              {directive.status !== 'withdrawn' && directive.status !== 'dismissed' ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setStatus(directive.id, directive.kind === 'policy' ? 'withdrawn' : 'dismissed')}
                  disabled={busy === directive.id}
                >
                  {directive.kind === 'policy' ? 'Withdraw' : 'Dismiss'}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="soft" style={{ fontSize: 12.5, marginTop: 12 }}>
          No directives yet. Whatever you write above goes into the next CEO/Manager prompt word for word.
        </p>
      )}
    </Card>
  );
}
