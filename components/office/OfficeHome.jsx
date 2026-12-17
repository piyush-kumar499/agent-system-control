'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { api } from '@/lib/api';
import { useOfficePoll, STATE_LABELS, money } from '@/lib/office';
import AgentModal from './AgentModal';
import Office2D from './Office2D';

const Office3D = dynamic(() => import('./Office3D'), {
  ssr: false,
  loading: () => <div className="office-loading">Loading 3D office…</div>,
});

const PIPELINE = [
  ['draft', 'Draft being written'],
  ['pending_approval', 'Waiting for my approval'],
  ['approved', 'Approved'],
  ['published', 'Published'],
];

function canUseWebGL() {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch {
    return false;
  }
}

export default function OfficeHome() {
  const router = useRouter();
  const summary = useOfficePoll('/api/office/summary', 6000);
  const approvals = useOfficePoll('/api/approvals', 8000);
  const escalations = useOfficePoll('/api/escalations', 8000);
  const activity = useOfficePoll('/api/office/activity?limit=12', 8000);

  const [view, setView] = useState('company');
  const [floor, setFloor] = useState(1);
  const [mode, setMode] = useState('3d');
  const [agentId, setAgentId] = useState(null);
  const [room, setRoom] = useState(null);
  const [query, setQuery] = useState('');
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(null);

  const reduced = useMemo(
    () => (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches),
    [],
  );

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('agent_office_view') : null;
    if (saved === '2d' || saved === '3d') setMode(saved);
    else if (reduced || !canUseWebGL()) setMode('2d');
  }, [reduced]);

  const switchMode = (next) => {
    setMode(next);
    if (typeof window !== 'undefined') window.localStorage.setItem('agent_office_view', next);
  };

  const agents = summary.data?.layout?.floors?.flatMap((f) => f.rooms.flatMap((r) => r.desks)) || [];
  const selectedAgent = agents.find((a) => a.agentId === agentId);
  const counters = summary.data?.counters || {};
  const pipeline = summary.data?.pipeline || {};
  const pending = approvals.data || [];
  const escalationsList = escalations.data || [];

  const doApproval = async (id, action) => {
    setBusy(`${id}:${action}`);
    setActionError(null);
    try {
      await api(`/api/approvals/${id}/${action}`, { method: 'POST' });
      await Promise.all([approvals.reload(), summary.reload()]);
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  };

  const jumpToAgent = (value) => {
    const q = value.trim().toLowerCase();
    if (!q) return;
    const found = agents.find((a) => a.name.toLowerCase().includes(q) || a.subject.toLowerCase().includes(q));
    if (!found) return;
    const entry = summary.data.layout.floors.find((f) =>
      f.rooms.some((r) => r.desks.some((d) => d.agentId === found.agentId)),
    );
    if (entry) setFloor(entry.number);
    setView('floor');
    setAgentId(found.agentId);
  };

  const officeProps = {
    summary: summary.data,
    view,
    selectedFloor: floor,
    reducedMotion: reduced,
    onAgent: setAgentId,
    onRoom: (r) => setRoom(r),
    onCabin: () => router.push('/approvals'),
    onBrain: () => router.push('/work'),
    query,
  };

  return (
    <Shell>
      <div className="office-home">
        <header className="office-topbar">
          <div>
            <h1>Virtual Office</h1>
            <p className="muted">Edulari AI instructors · live from the agent system</p>
          </div>
          <div className="office-controls">
            <input
              className="office-search"
              placeholder="Find an agent or department…"
              value={query}
              onChange={(e) => { setQuery(e.target.value); jumpToAgent(e.target.value); }}
            />
            <select value={view} onChange={(e) => setView(e.target.value)}>
              <option value="company">Company</option>
              <option value="floor">Floor {floor}</option>
              <option value="room">Room</option>
            </select>
            <select value={floor} onChange={(e) => setFloor(Number(e.target.value))}>
              {(summary.data?.layout?.floors || [{ number: 1 }]).map((f) => (
                <option key={f.number} value={f.number}>Floor {f.number}</option>
              ))}
            </select>
            <button type="button" className="btn-ghost" onClick={() => switchMode(mode === '3d' ? '2d' : '3d')}>
              {mode === '3d' ? '2D fallback' : '3D office'}
            </button>
          </div>
        </header>

        <div className="office-counters">
          <Link href="/agents"><span><strong>{counters.agents ?? 0}</strong> agents</span></Link>
          <span><strong>{counters.working ?? 0}</strong> working now</span>
          <span><strong>{counters.blogsPublished ?? 0}</strong> blogs today</span>
          <Link href="/approvals"><span><strong>{counters.pendingApprovals ?? 0}</strong> awaiting approval</span></Link>
          <span><strong>{money(counters.spendToday)}</strong> / {money(counters.globalCap)} spend today</span>
          <Link href="/activity?level=error"><span><strong>{counters.errors24h ?? 0}</strong> errors / 24h</span></Link>
        </div>

        {actionError ? <p className="error">{actionError.message}</p> : null}

        <div className="office-stage">
          {mode === '3d' && canUseWebGL() ? <Office3D {...officeProps} /> : <Office2D {...officeProps} />}
          <div className="office-legend">
            {Object.entries(STATE_LABELS).map(([key, label]) => (
              <span key={key}><i className={`dot dot-${key}`} /> {label}</span>
            ))}
          </div>
        </div>

        <div className="office-grid">
          <section className="office-panel">
            <h2>Content pipeline</h2>
            <div className="pipeline">
              {PIPELINE.map(([key, label]) => (
                <div key={key} className={`pipeline-step${key === 'pending_approval' && pipeline[key] ? ' pulse' : ''}`}>
                  <strong>{pipeline[key] || 0}</strong>
                  <span>{label}</span>
                </div>
              ))}
            </div>
            <h2>Shared Brain → Work</h2>
            <p className="muted">The hub assigns work to departments. Open <Link href="/work">Work assignment</Link> or <Link href="/activity">Activity</Link>.</p>
          </section>

          <section className="office-panel">
            <h2>Agent asks</h2>
            {!pending.length && !escalationsList.length ? <p className="muted">Nothing needs your decision right now.</p> : null}
            {pending.map((course) => (
              <div className="ask-card" key={course.id}>
                <strong>{course.title}</strong>
                <p className="muted">{course.subject} · agent {course.agent_id}</p>
                <div className="row-actions">
                  <button type="button" className="btn" disabled={busy} onClick={() => doApproval(course.id, 'approve')}>Approve & publish</button>
                  <button type="button" className="btn-danger" disabled={busy} onClick={() => {
                    if (window.confirm('Reject and delete this draft? The generated course and its lessons will be permanently removed.')) doApproval(course.id, 'reject');
                  }}>Reject & delete draft</button>
                </div>
              </div>
            ))}
            {escalationsList.map((esc) => (
              <div className="ask-card ask-escalation" key={esc.id}>
                <strong>Escalation · {esc.kind}</strong>
                <p className="muted">Agent {esc.agent_id} · {esc.created_at}</p>
                <p>{esc.question}</p>
              </div>
            ))}
          </section>

          <section className="office-panel">
            <h2>Live activity</h2>
            <ul className="feed">
              {(activity.data?.items || []).map((a) => (
                <li key={a.id}><span className={`level level-${a.level}`}>{a.level}</span> {a.message} <span className="muted">{a.created_at}</span></li>
              ))}
              {!activity.data?.items?.length ? <li className="muted">No activity recorded yet.</li> : null}
            </ul>
          </section>
        </div>

        {selectedAgent ? <AgentModal agent={selectedAgent} onClose={() => setAgentId(null)} onSaved={() => { summary.reload(); setAgentId(null); }} /> : null}
        {room ? (
          <div className="modal-backdrop" onClick={() => setRoom(null)}>
            <div className="modal room-modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-head"><h2>{room.name}</h2><button type="button" className="btn-ghost" onClick={() => setRoom(null)}>Close</button></div>
              <div className="modal-body">
                <p className="muted">Floor {room.floor} · {room.desks.length} agents</p>
                <table>
                  <thead><tr><th>Agent</th><th>State</th><th>Task</th></tr></thead>
                  <tbody>
                    {room.desks.map((d) => (
                      <tr key={d.agentId} onClick={() => { setRoom(null); setAgentId(d.agentId); }}>
                        <td>{d.name}</td><td>{STATE_LABELS[d.state] || d.state}</td><td className="muted">{d.currentTask || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </Shell>
  );
}
