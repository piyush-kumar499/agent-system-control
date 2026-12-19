'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useOfficePoll } from '@/lib/office';
import { STATE_LABELS, money } from '@/lib/office';

const EMPTY = {
  name: '', subject: '', persona: '', teachingStyle: '', tone: '',
  provider: 'mock', model: '', baseUrl: '', apiKey: '',
  lessonsPerDay: 0, blogsPerDay: 0, dailyCapUsd: 5,
};

export default function AgentModal({ agent, onClose, onSaved, onPossess }) {
  const id = agent?.id || agent?.agentId;
  const [tab, setTab] = useState('details');
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const work = useOfficePoll(id ? `/api/office/work?agentId=${encodeURIComponent(id)}&limit=20` : '/api/office/work?limit=0', 30000);
  const activity = useOfficePoll(id ? `/api/office/activity?agentId=${encodeURIComponent(id)}&limit=10` : '/api/office/activity?limit=0', 30000);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    setForm({
      name: agent.name || '',
      subject: agent.subject || '',
      persona: agent.persona || '',
      teachingStyle: agent.teachingStyle || '',
      tone: agent.tone || '',
      provider: agent.provider || 'mock',
      model: agent.model || '',
      baseUrl: agent.baseUrl || '',
      apiKey: '',
      lessonsPerDay: agent.lessonsPerDay ?? 0,
      blogsPerDay: agent.blogsPerDay ?? 0,
      dailyCapUsd: agent.dailyCapUsd ?? 5,
    });
    setTab('details');
    setError(null);
    setNotice(null);

    // Hydrate full agent metadata when opened from a minimal layout desk entry.
    if (id && agent.provider === undefined) {
      let alive = true;
      api(`/api/agents/${encodeURIComponent(id)}`)
        .then((full) => {
          if (!alive || !full) return;
          setForm({
            name: full.name || '',
            subject: full.subject || '',
            persona: full.persona || '',
            teachingStyle: full.teachingStyle || '',
            tone: full.tone || '',
            provider: full.provider || 'mock',
            model: full.model || '',
            baseUrl: full.baseUrl || '',
            apiKey: '',
            lessonsPerDay: full.lessonsPerDay ?? 0,
            blogsPerDay: full.blogsPerDay ?? 0,
            dailyCapUsd: full.dailyCapUsd ?? 5,
          });
        })
        .catch(() => {});
      return () => { alive = false; };
    }
    return undefined;
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  const save = async (event) => {
    event.preventDefault();
    if (!id) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload = { ...form };
      if (!payload.apiKey) delete payload.apiKey;
      await api(`/api/agents/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
      setNotice('Saved. The office is updating.');
      onSaved?.();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const act = async (action) => {
    if (!id) return;
    if (action === 'delete' && !window.confirm(
      'Block this agent? Its courses, blogs and profile stay published and it can be re-enabled later.',
    )) return;
    setBusy(true);
    setError(null);
    try {
      if (action === 'delete') await api(`/api/agents/${encodeURIComponent(id)}`, { method: 'DELETE' });
      else await api(`/api/agents/${encodeURIComponent(id)}/${action}`, { method: 'POST' });
      setNotice(action === 'delete' ? 'Agent blocked. Its published content is unchanged.' : `Agent ${action}d.`);
      onSaved?.();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>{agent.name}</h2>
            <p className="muted">{agent.subject} · {STATE_LABELS[agent.state] || agent.state}</p>
          </div>
          <div className="row-actions">
            {onPossess && id ? (
              <button type="button" className="btn btn-sm" onClick={() => onPossess(id)}>
                Walk in 3D
              </button>
            ) : null}
            <button type="button" className="btn-ghost btn-sm" onClick={onClose}>Close</button>
          </div>
        </div>

        <div className="modal-tabs">
          <button type="button" className={tab === 'details' ? 'active' : ''} onClick={() => setTab('details')}>Details</button>
          <button type="button" className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>Settings</button>
        </div>

        {error ? <p className="error">{error.message}</p> : null}
        {notice ? <p className="notice">{notice}</p> : null}

        {tab === 'details' ? (
          <div className="modal-body">
            <div className="detail-grid">
              <div><span>State</span><strong>{STATE_LABELS[agent.state] || agent.state}</strong></div>
              <div><span>Why</span><strong>{agent.stateReason}</strong></div>
              <div><span>Current task</span><strong>{agent.currentTask || 'No task in progress'}</strong></div>
              <div><span>Department / room</span><strong>{agent.subject}</strong></div>
              <div><span>Cadence</span><strong>{agent.lessonsPerDay} lessons · {agent.blogsPerDay} blogs / day</strong></div>
              <div><span>Provider / model</span><strong>{agent.provider} · {agent.model || '—'}</strong></div>
              <div><span>Last activity</span><strong>{agent.lastActivityAt || '—'}</strong></div>
              <div><span>Today</span><strong>{Object.entries(agent.completedToday || {}).map(([k, v]) => `${k} ${v}`).join(' · ') || 'nothing yet'}</strong></div>
            </div>
            <div className="spend-row">
              <span>Spend today {money(agent.spendToday)} / {money(agent.dailyCapUsd)}</span>
              <div className="spend-bar"><i style={{ width: `${Math.min(100, (agent.spendToday / Math.max(1, agent.dailyCapUsd)) * 100)}%` }} /></div>
            </div>
            <h3>Recent work</h3>
            <table>
              <thead><tr><th>When</th><th>Type</th><th>Status</th><th>Error</th></tr></thead>
              <tbody>
                {(work.data?.items || []).map((w) => (
                  <tr key={w.id}>
                    <td className="muted">{w.updated_at}</td>
                    <td>{w.type}</td>
                    <td>{w.status}</td>
                    <td className="muted">{w.error || '—'}</td>
                  </tr>
                ))}
                {!work.data?.items?.length ? <tr><td colSpan="4" className="muted">No work recorded.</td></tr> : null}
              </tbody>
            </table>
            <h3>Latest activity</h3>
            <ul className="feed">
              {(activity.data?.items || []).map((a) => (
                <li key={a.id}><span className={`level level-${a.level}`}>{a.level}</span> {a.message} <span className="muted">{a.created_at}</span></li>
              ))}
              {!activity.data?.items?.length ? <li className="muted">No activity recorded.</li> : null}
            </ul>
          </div>
        ) : (
          <form className="modal-body" onSubmit={save}>
            <div className="form-grid">
              <label>Name<input value={form.name} onChange={change('name')} required /></label>
              <label>Subject<input value={form.subject} onChange={change('subject')} required /></label>
              <label>Provider
                <select value={form.provider} onChange={change('provider')}>
                  <option value="mock">mock</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="gemini">Gemini</option>
                  <option value="generic">generic OpenAI-compatible</option>
                </select>
              </label>
              <label>Model<input value={form.model} onChange={change('model')} /></label>
              <label>Base URL<input value={form.baseUrl} onChange={change('baseUrl')} /></label>
              <label>Lessons / day<input type="number" min="0" value={form.lessonsPerDay} onChange={change('lessonsPerDay')} /></label>
              <label>Blogs / day<input type="number" min="0" value={form.blogsPerDay} onChange={change('blogsPerDay')} /></label>
              <label>Daily cap (USD)<input type="number" step="0.01" min="0" value={form.dailyCapUsd} onChange={change('dailyCapUsd')} /></label>
            </div>
            <label>Persona<textarea value={form.persona} onChange={change('persona')} /></label>
            <div className="form-grid">
              <label>Teaching style<input value={form.teachingStyle} onChange={change('teachingStyle')} /></label>
              <label>Tone<input value={form.tone} onChange={change('tone')} /></label>
            </div>
            <label>Replace API key <span className="muted">(leave blank to keep the stored key)</span>
              <input type="password" value={form.apiKey} onChange={change('apiKey')} autoComplete="off" />
            </label>
            <div className="row-actions">
              <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
              <button className="btn-ghost" type="button" disabled={busy} onClick={() => act(agent.status === 'active' ? 'disable' : 'enable')}>
                {agent.status === 'active' ? 'Disable agent' : 'Enable agent'}
              </button>
            </div>
            <div className="danger-zone">
              <h3>Danger zone</h3>
              <p className="muted">Blocking only stops access. Courses, blogs and the public profile stay exactly as they are, and the agent can be re-enabled later.</p>
              <button className="btn-danger" type="button" disabled={busy} onClick={() => act('delete')}>Block agent</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
