'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import Shell from '@/components/Shell';
import { api } from '@/lib/api';
import { useOfficePoll, STATE_LABELS, money } from '@/lib/office';
import AgentModal from './AgentModal';
import Office2D from './Office2D';
import OFFICE_LAYOUT from '../../public/office-assets/layout.json';

const Office3D = dynamic(() => import('./Office3D'), {
  ssr: false,
  loading: () => <div className="office-loading">Loading 3D office…</div>,
});

const Possession = dynamic(() => import('./Possession'), {
  ssr: false,
  loading: () => <div className="office-loading office-loading--possession">Entering the 3D office…</div>,
});

const REAL_MAX_AGENTS = 25;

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

const HUD_ICONS = {
  in: <><circle cx="11" cy="11" r="7" /><path d="M11 8v6M8 11h6M20.5 20.5L16.3 16.3" /></>,
  out: <><circle cx="11" cy="11" r="7" /><path d="M8 11h6M20.5 20.5L16.3 16.3" /></>,
  left: <><path d="M4 12a8 8 0 1 0 2.6-5.9" /><path d="M4 4.5V9h4.5" /></>,
  right: <><path d="M20 12a8 8 0 1 1-2.6-5.9" /><path d="M20 4.5V9h-4.5" /></>,
  top: <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9" /></>,
  reset: <><path d="M3.5 12a8.5 8.5 0 1 0 2.2-5.7" /><path d="M3.5 4v4.4h4.4" /><circle cx="12" cy="12" r="2" /></>,
  shell: <><path d="M3 9.5L12 4l9 5.5v9L12 24l-9-5.5z" /><path d="M3 9.5l9 5.5 9-5.5M12 15v9" /></>,
};

function HudButton({ label, icon, onClick }) {
  return (
    <button type="button" className="office-tool" aria-label={label} title={label} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {HUD_ICONS[icon]}
      </svg>
    </button>
  );
}

export default function OfficeHome() {
  const router = useRouter();
  const summary = useOfficePoll('/api/office/summary', 6000);
  const approvals = useOfficePoll('/api/approvals', 8000);
  const escalations = useOfficePoll('/api/escalations', 8000);
  const activity = useOfficePoll('/api/office/activity?limit=12', 8000);

  const [view, setView] = useState('floor');
  const [floor, setFloor] = useState(1);
  const [roomFocus, setRoomFocus] = useState(null);
  const [mode, setMode] = useState('3d');
  const [agentId, setAgentId] = useState(null);
  const [query, setQuery] = useState('');
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [shellMode, setShellMode] = useState(null);
  const [sharedRooms, setSharedRooms] = useState([]);
  const [possessing, setPossessing] = useState(null);
  const [showShell, setShowShell] = useState(false);
  const viewerRef = useRef(null);
  const initialised = useRef(false);

  useEffect(() => {
    const api = viewerRef.current;
    if (!api || typeof api.shellAlways !== 'function') return;
    api.shellAlways(showShell);
    // Pull back to the whole-building frame when the exterior comes on, and
    // return to the floor frame when it goes away, so the toggle always reads.
    if (typeof api.company === 'function') {
      if (showShell) api.company();
      else api.reset();
    }
  }, [showShell, mode]);

  const reduced = useMemo(
    () => (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches),
    [],
  );
  const webgl = useMemo(() => canUseWebGL(), []);

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('agent_office_view') : null;
    if (saved === '2d' || saved === '3d') setMode(saved);
    else if (reduced || !webgl) setMode('2d');
  }, [reduced, webgl]);

  const switchMode = (next) => {
    setMode(next);
    if (typeof window !== 'undefined') window.localStorage.setItem('agent_office_view', next);
  };

  const serverFloors = summary.data?.layout?.floors || [];
  // The building always has at least two floors: an empty upper floor is
  // synthesised client-side until the organisation fills it in.
  const floors = useMemo(() => {
    if (!serverFloors.length) return [];
    const maxNo = Math.max(2, ...serverFloors.map((f) => Number(f?.number) || 0));
    const out = [];
    for (let n = 1; n <= maxNo; n += 1) {
      const found = serverFloors.find((f) => Number(f.number) === n);
      out.push(found ? { ...found } : { number: n, rooms: [], synthetic: true });
    }
    return out;
  }, [serverFloors]);
  const floorOptions = floors.length ? floors : [{ number: 1, rooms: [] }];
  const currentFloor = floorOptions.find((f) => f.number === floor) || floorOptions[0];
  const hasLayout = floors.length > 0;

  const allRooms = useMemo(
    () => floors.flatMap((f) => f.rooms.map((r) => ({ ...r, floor: f.number }))),
    [floors],
  );
  const physicalRooms = useMemo(
    () => new Map((OFFICE_LAYOUT.rooms || []).map((r) => [r.id, r])),
    [],
  );
  const agents = useMemo(() => allRooms.flatMap((r) => r.desks), [allRooms]);
  const selectedAgent = agents.find((a) => a.agentId === agentId);
  const focusedRoom = useMemo(() => {
    if (!roomFocus) return null;
    const server = allRooms.find((r) => r.id === roomFocus.id && r.floor === roomFocus.floor);
    if (server) return server;
    const phys = physicalRooms.get(roomFocus.id);
    if (phys) return { ...phys, floor: roomFocus.floor, desks: [], physical: true };
    return null;
  }, [roomFocus, allRooms, physicalRooms]);

  // If the focused room or selected floor disappears after a layout refresh, recover cleanly.
  useEffect(() => {
    if (!hasLayout) return;
    if (roomFocus && !focusedRoom) {
      setRoomFocus(null);
      if (view === 'room') setView('floor');
    }
    if (!floorOptions.some((f) => f.number === floor)) setFloor(floorOptions[0].number);
  }, [hasLayout, roomFocus, focusedRoom, view, floor, floorOptions]);

  // Physical compartments only exist in the real shell; drop their focus when
  // the office switches to the procedural building.
  useEffect(() => {
    if (shellMode && shellMode !== 'real' && roomFocus?.physicalOnly) {
      setRoomFocus(null);
      if (view === 'room') setView('floor');
    }
  }, [shellMode, roomFocus, view]);

  // Sensible opening shot: multi-floor or large organisations start at the building view.
  useEffect(() => {
    if (!summary.data?.layout || initialised.current) return;
    initialised.current = true;
    const list = summary.data.layout.floors || [];
    const total = list.reduce((n, f) => n + f.rooms.reduce((m, r) => m + r.desks.length, 0), 0);
    if (list.length > 1 || total > REAL_MAX_AGENTS) setView('company');
    if (list.length && !list.some((f) => f.number === floor)) setFloor(list[0].number);
  }, [summary.data, floor]);

  const counters = summary.data?.counters || {};
  const pipeline = summary.data?.pipeline || {};
  const pending = approvals.data || [];
  const escalationsList = escalations.data || [];
  const pendingCount = pending.length + escalationsList.length;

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

  const focusRoom = (room, floorNo) => {
    if (!room) return;
    const f = Number(floorNo || room.floor || floor);
    setFloor(f);
    setRoomFocus({ id: room.id, floor: f, physicalOnly: Boolean(room.physical) });
    setView('room');
  };

  const changeFloor = (next) => {
    setFloor(next);
    if (roomFocus && roomFocus.floor !== next) {
      setRoomFocus(null);
      if (view === 'room') setView('floor');
    }
  };

  const changeView = (next) => {
    if (next === 'room') {
      const rooms = currentFloor.rooms || [];
      const room = rooms.find((r) => r.id === roomFocus?.id && roomFocus?.floor === currentFloor.number) || rooms[0];
      if (room) focusRoom(room, currentFloor.number);
      else setView('floor');
      return;
    }
    setView(next);
  };

  const jumpToAgent = (value) => {
    const q = value.trim().toLowerCase();
    if (!q) return;
    const found = agents.find((a) => a.name.toLowerCase().includes(q) || a.subject.toLowerCase().includes(q));
    if (!found) return;
    const entry = floors.find((f) => f.rooms.some((r) => r.desks.some((d) => d.agentId === found.agentId)));
    if (entry) setFloor(entry.number);
    setView('floor');
    setAgentId(found.agentId);
  };

  const handleZoomLevel = (next) => {
    if (next === 'company') {
      setView('company');
      return;
    }
    if (next === 'floor') {
      setView('floor');
      return;
    }
    if (next === 'room') {
      const rooms = currentFloor.rooms || [];
      const room = rooms.find((r) => r.id === roomFocus?.id && roomFocus?.floor === currentFloor.number) || rooms[0];
      if (room) focusRoom(room, currentFloor.number);
      else setView('floor');
    }
  };

  const zoomIn = () => {
    if (view === 'company') {
      setView('floor');
      return;
    }
    if (view === 'floor') {
      const rooms = currentFloor.rooms || [];
      const room = rooms.find((r) => r.id === roomFocus?.id && roomFocus?.floor === currentFloor.number) || rooms[0];
      if (room) focusRoom(room, currentFloor.number);
      return;
    }
    viewerRef.current?.dolly(0.8);
  };

  const zoomOut = () => {
    if (view === 'room') {
      setView('floor');
      return;
    }
    if (view === 'floor') {
      setView('company');
      return;
    }
    viewerRef.current?.dolly(1.25);
  };

  const rotate = (delta) => viewerRef.current?.rotate(delta);
  const topView = () => viewerRef.current?.top();
  const resetView = () => viewerRef.current?.reset();

  const officeProps = {
    summary: summary.data,
    floors,
    view,
    selectedFloor: currentFloor.number,
    roomFocus,
    reducedMotion: reduced,
    onAgent: setAgentId,
    onPossess: (id) => {
      if (!hasLayout) return;
      setAgentId(null);
      setPossessing({ id });
    },
    onRoom: focusRoom,
    onCabin: () => router.push('/approvals'),
    onBrain: () => router.push('/work'),
    onZoomLevel: handleZoomLevel,
    pending: pendingCount,
    query,
    onShellMode: setShellMode,
    onSharedRooms: setSharedRooms,
  };

  const is3d = mode === '3d' && webgl;
  const floorAgentCount = (currentFloor.rooms || []).reduce((n, r) => n + r.desks.length, 0);
  const showRoster = view !== 'company' || floors.length <= 1;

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
            <select value={view} onChange={(e) => changeView(e.target.value)} aria-label="Office view">
              <option value="company">Company</option>
              <option value="floor">Floor {currentFloor.number}</option>
              <option value="room">Room</option>
            </select>
            <select value={currentFloor.number} onChange={(e) => changeFloor(Number(e.target.value))} aria-label="Floor">
              {floorOptions.map((f) => (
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

        <div className={`office-stage office-stage--${mode}`}>
          {!possessing ? (is3d ? <Office3D {...officeProps} apiRef={viewerRef} /> : <Office2D {...officeProps} />) : <div className="office-possessing-placeholder" aria-hidden="true" />}

          {is3d && hasLayout ? (
            <>
              <nav className="office-breadcrumb" aria-label="Office location">
                <button type="button" className={view === 'company' ? 'is-active' : ''} onClick={() => setView('company')}>Building</button>
                <span aria-hidden="true">/</span>
                <button type="button" className={view === 'floor' ? 'is-active' : ''} onClick={() => setView('floor')}>Floor {currentFloor.number}</button>
                {focusedRoom ? (
                  <>
                    <span aria-hidden="true">/</span>
                    <button type="button" className={view === 'room' ? 'is-active' : ''} onClick={() => focusRoom(focusedRoom, focusedRoom.floor)}>
                      {focusedRoom.name}
                    </button>
                  </>
                ) : null}
              </nav>

              <div className="office-toolbar" role="toolbar" aria-label="Camera controls">
                <HudButton label="Zoom in" icon="in" onClick={zoomIn} />
                <HudButton label="Zoom out" icon="out" onClick={zoomOut} />
                <span className="office-tool-divider" aria-hidden="true" />
                <HudButton label="Rotate left" icon="left" onClick={() => rotate(-Math.PI / 4)} />
                <HudButton label="Rotate right" icon="right" onClick={() => rotate(Math.PI / 4)} />
                <HudButton label="Top view" icon="top" onClick={topView} />
                <HudButton label="Reset view" icon="reset" onClick={resetView} />
                <button
                  type="button"
                  className={`office-tool office-tool--toggle${showShell ? ' is-active' : ''}`}
                  aria-pressed={showShell}
                  aria-label={showShell ? 'Hide building exterior' : 'Show building exterior'}
                  title={showShell ? 'Full building shell on · click to see inside' : 'Show the full building shell'}
                  onClick={() => setShowShell((v) => !v)}
                >
                  Shell
                </button>
              </div>
              <div className="office-hint">Drag to orbit · right-drag to pan · scroll to zoom</div>
            </>
          ) : null}

          <div className="office-legend" aria-label="Agent state legend">
            {Object.entries(STATE_LABELS).map(([key, label]) => (
              <span key={key}><i className={`dot dot-${key}`} /> {label}</span>
            ))}
          </div>

          {is3d && view === 'room' && focusedRoom ? (
            <aside className="office-room-card" aria-label={`${focusedRoom.name} room panel`}>
              <div className="room-card-head">
                <div>
                  <h2>{focusedRoom.name}</h2>
                  <p className="muted">
                    {focusedRoom.physical
                      ? `Floor ${focusedRoom.floor} · shared space`
                      : `Floor ${focusedRoom.floor} · ${focusedRoom.desks.length} ${focusedRoom.desks.length === 1 ? 'agent' : 'agents'}`}
                  </p>
                </div>
                <button type="button" className="btn-ghost room-card-close" onClick={() => setView('floor')}>Close</button>
              </div>
              <div className="room-card-list">
                {focusedRoom.desks.length ? focusedRoom.desks.map((desk) => (
                  <button type="button" className="room-agent-row" key={desk.agentId} onClick={() => setAgentId(desk.agentId)}>
                    <span className={`dot dot-${desk.state}`} aria-hidden="true" />
                    <span className="room-agent-main">
                      <strong>{desk.name}</strong>
                      <small>{STATE_LABELS[desk.state] || desk.state}{desk.currentTask ? ` · ${desk.currentTask}` : ''}</small>
                    </span>
                  </button>
                )) : <p className="muted">No agents are assigned to this room yet.</p>}
              </div>
            </aside>
          ) : null}
        </div>

        {showRoster ? (
          <section className="office-roster" aria-label={`Agents on floor ${currentFloor.number}`}>
            <div className="roster-head">
              <strong>Floor {currentFloor.number} roster</strong>
              <span className="muted">{floorAgentCount} {floorAgentCount === 1 ? 'agent' : 'agents'} · {(currentFloor.rooms || []).length} {(currentFloor.rooms || []).length === 1 ? 'room' : 'rooms'}</span>
            </div>
            {currentFloor.rooms?.length ? (
              <div className="roster-rooms">
                {(currentFloor.rooms || []).map((room) => (
                  <div className={`roster-room${focusedRoom?.id === room.id && focusedRoom?.floor === currentFloor.number ? ' is-focused' : ''}`} key={room.id}>
                    <button type="button" className="roster-room-name" onClick={() => focusRoom(room, currentFloor.number)}>
                      {room.name} <span>· {room.desks.length}</span>
                    </button>
                    <div className="roster-chips">
                      {room.desks.map((desk) => (
                        <button
                          type="button"
                          key={desk.agentId}
                          className={`office-agent-chip office-agent-chip--${desk.state}`}
                          onClick={() => setAgentId(desk.agentId)}
                          title={`${desk.name} · ${STATE_LABELS[desk.state] || desk.state}`}
                        >
                          <span className="chip-dot" aria-hidden="true" />
                          <span>{desk.name}</span>
                        </button>
                      ))}
                        {!room.desks.length ? <span className="muted roster-empty">Empty</span> : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="muted">No rooms yet. Create an agent to open a department room.</p>}
          </section>
        ) : null}

        {shellMode === 'real' && sharedRooms.length ? (
          <section className="office-roster" aria-label="Shared spaces">
            <div className="roster-head">
              <strong>Shared spaces</strong>
              <span className="muted">{sharedRooms.length} {sharedRooms.length === 1 ? 'compartment' : 'compartments'}</span>
            </div>
            <div className="roster-rooms">
              {sharedRooms.map((room) => (
                <div className={`roster-room${roomFocus?.id === room.id ? ' is-focused' : ''}`} key={room.id}>
                  <button type="button" className="roster-room-name" onClick={() => focusRoom({ ...room, physical: true }, 1)}>
                    {room.name} <span>· shared</span>
                  </button>
                  <div className="roster-chips">
                    <span className="muted roster-empty">Empty</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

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
            <h2>Shared Brain · Work</h2>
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
                  <button type="button" className="btn" disabled={busy} onClick={() => doApproval(course.id, 'approve')}>Approve &amp; publish</button>
                  <button type="button" className="btn-danger" disabled={busy} onClick={() => {
                    if (window.confirm('Reject and delete this draft? The generated course and its lessons will be permanently removed.')) doApproval(course.id, 'reject');
                  }}>Reject &amp; delete draft</button>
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

        {possessing && hasLayout && is3d ? (
          <Possession
            floors={floors}
            agents={agents}
            reducedMotion={reduced}
            initialId={possessing.id}
            initialFloor={floor}
            modalOpen={Boolean(selectedAgent)}
            onOpenAgent={(id) => setAgentId(id)}
            onExit={(info) => {
              setPossessing(null);
              if (info?.floor && floorOptions.some((f) => f.number === info.floor)) setFloor(info.floor);
            }}
          />
        ) : null}
      </div>
    </Shell>
  );
}
