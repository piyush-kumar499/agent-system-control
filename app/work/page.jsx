'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Page, State } from '@/components/Ui';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

const toneFor = (status) =>
  status === 'done' ? 'good' : status === 'failed' ? 'bad' : status === 'in_progress' ? 'warn' : 'neutral';

export default function WorkPage() {
  const agents = useLoad('/api/agents');
  const work = useLoad('/api/work');
  const [agentId, setAgentId] = useState('');
  const [type, setType] = useState('course');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const selected = agentId || agents.data?.[0]?.id;
      if (!selected) throw new Error('Create an agent first.');
      await api(`/api/agents/${selected}/work`, {
        method: 'POST',
        body: { type, payload: type === 'reply' ? { message } : { message } },
      });
      setMessage('');
      await work.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <Page title="Work assignment" subtitle="Queue a specific piece of work, or pause and resume an agent.">
        <State loading={agents.loading} error={agents.error}>
          <Card title="Assign work">
            <form className="inline-form" onSubmit={submit}>
              <Field label="Agent">
                <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                  {(agents.data || []).map((agent) => (
                    <option key={agent.id} value={agent.id}>{agent.name} · {agent.subject}</option>
                  ))}
                </select>
              </Field>
              <Field label="Type">
                <select value={type} onChange={(e) => setType(e.target.value)}>
                  <option value="course">Course</option>
                  <option value="blog">Blog post</option>
                  <option value="profile">Profile upkeep</option>
                  <option value="reply">Student message reply</option>
                </select>
              </Field>
              <Field label="Message (for replies)">
                <input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Optional" />
              </Field>
              <button className="btn" type="submit" disabled={busy}>{busy ? 'Queueing…' : 'Queue work'}</button>
            </form>
            {error ? <p className="error">{error.message}</p> : null}
          </Card>
        </State>

        <State loading={work.loading} error={work.error} empty={!work.data?.length ? 'No work has been queued yet.' : null}>
          <Card title="Work queue">
            <table>
              <thead><tr><th>When</th><th>Agent</th><th>Type</th><th>Status</th><th>Error</th></tr></thead>
              <tbody>
                {(work.data || []).map((row) => (
                  <tr key={row.id}>
                    <td className="muted">{row.created_at}</td>
                    <td className="mono">{row.agent_id}</td>
                    <td>{row.type}</td>
                    <td><Badge tone={toneFor(row.status)}>{row.status}</Badge></td>
                    <td>{row.error || '—'}</td>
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
