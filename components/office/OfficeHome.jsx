'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

const HUD_ICONS = {
  in: <><circle cx="11" cy="11" r="7" /><path d="M11 8v6M8 11h6M20.5 20.5L16.3 16.3" /></>,
  out: <><circle cx="11" cy="11" r="7" /><path d="M8 11h6M20.5 20.5L16.3 16.3" /></>,
  left: <><path d="M4 12a8 8 0 1 0 2.6-5.9" /><path d="M4 4.5V9h4.5" /></>,
  right: <><path d="M20 12a8 8 0 1 1-2.6-5.9" /><path d="M20 4.5V9h-4.5" /></>,
  iso: <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9" /></>,
  front: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M9 19v-5h6v5M8 9h2M14 9h2" /></>,
  top: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 12h16M12 4v16" /></>,
  spin: <><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 3v6h-6" /></>,
  reset: <><path d="M3.5 12a8.5 8.5 0 1 0 2.2-5.7" /><path d="M3.5 4v4.4h4.4" /><circle cx="12" cy="12" r="2" /></>,
  expand: <><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" /></>,
  collapse: <><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" /></>,
  refresh: <><path d="M20 11a8 8 0 1 0 2 5.3" /><path d="M20 4v7h-7" /></>,
  dots: <><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></>,
  power: <><path d="M12 2v10M18.36 6.64a9 9 0 1 1-12.73 0" /></>,
};

function canUseWebGL() {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch {
    return false;
  }
}

function isEditable(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function HudButton({ label, icon, active = false, onClick }) {
  return (
    <button
      type="button"
      className={`office-tool${active ? ' is-active' : ''}`}
      aria-label={label}
      aria-pressed={active || undefined}
      title={label}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {HUD_ICONS[icon]}
      </svg>
    </button>
  );
}

export default function OfficeHome() {
  const router = useRouter();
  const summary = useOfficePoll('/api/office/summary', 15000);
  const approvals = useOfficePoll('/api/approvals', 30000);
  const escalations = useOfficePoll('/api/escalations', 30000);
  const activity = useOfficePoll('/api/office/activity?limit=12', 30000);

  const [view, setView] = useState('floor');
  const [floor, setFloor] = useState(1);
  const [roomFocus, setRoomFocus] = useState(null);
  const [mode, setMode] = useState('3d');
  const [agentId, setAgentId] = useState(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [stateFilter, setStateFilter] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [shellMode, setShellMode] = useState(null);
  const [sharedRooms, setSharedRooms] = useState([]);
  const [possessing, setPossessing] = useState(null);
  const [showShell, setShowShell] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [powerBusy, setPowerBusy] = useState(false);
  const [powerOverride, setPowerOverride] = useState(null);
  const viewerRef = useRef(null);
  const stageRef = useRef(null);
  const menuWrapRef = useRef(null);
  const initialised = useRef(false);
  const shellMounted = useRef(false);
  const searchWrapRef = useRef(null);
  const searchInputRef = useRef(null);

  // Only glide camera when the user explicitly toggles the building shell.
  useEffect(() => {
    const camApi = viewerRef.current;
    if (!camApi || typeof camApi.shellAlways !== 'function') return;
    camApi.shellAlways(showShell);
    if (!shellMounted.current) {
      shellMounted.current = true;
      return;
    }
    if (showShell) camApi.company?.();
    else camApi.reset?.();
  }, [showShell, mode]);

  useEffect(() => {
    viewerRef.current?.autoRotate?.(autoRotate);
  }, [autoRotate, mode]);

  // Close search dropdown & 3D actions menu on outside click.
  useEffect(() => {
    const onDown = (e) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) {
        setSearchOpen(false);
      }
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, []);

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
  const selectedAgent = agents.find((a) => (a.agentId || a.id) === agentId);
  const focusedRoom = useMemo(() => {
    if (!roomFocus) return null;
    const server = allRooms.find((r) => r.id === roomFocus.id && r.floor === roomFocus.floor);
    if (server) return server;
    const phys = physicalRooms.get(roomFocus.id);
    if (phys) return { ...phys, floor: roomFocus.floor, desks: [], physical: true };
    return null;
  }, [roomFocus, allRooms, physicalRooms]);

  // Live search matches for dropdown (agents + rooms).
  const searchMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { agents: [], rooms: [] };
    const matchedAgents = allRooms.flatMap((room) =>
      room.desks
        .filter((d) => `${d.name} ${d.subject} ${d.state} ${room.name}`.toLowerCase().includes(q))
        .map((d) => ({ ...d, roomId: room.id, roomName: room.name, floor: room.floor })),
    ).slice(0, 8);
    const matchedRooms = allRooms
      .filter((r) => `${r.name} ${r.subject}`.toLowerCase().includes(q))
      .slice(0, 4);
    return { agents: matchedAgents, rooms: matchedRooms };
  }, [query, allRooms]);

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
  const officeEnabled = powerOverride !== null ? powerOverride : summary.data?.officeEnabled !== false;
  useEffect(() => {
    if (powerOverride !== null && summary.data?.officeEnabled === powerOverride) {
      setPowerOverride(null);
    }
  }, [powerOverride, summary.data?.officeEnabled]);
  const pending = approvals.data || [];
  const escalationsList = escalations.data || [];
  const pendingCount = pending.length + escalationsList.length;

  const toggleOfficePower = useCallback(async () => {
    const next = !officeEnabled;
    if (!next && !window.confirm('Turn OFF the entire office? All agents, CEO, Manager, and scheduled tasks will pause until turned back ON.')) {
      return;
    }
    setPowerBusy(true);
    setActionError(null);
    setPowerOverride(next);
    try {
      const res = await api('/api/office/power', { method: 'POST', body: { enabled: next } });
      const confirmed = typeof res?.enabled === 'boolean' ? res.enabled : next;
      setPowerOverride(confirmed);
      await summary.reload();
    } catch (err) {
      setPowerOverride(null);
      setActionError(err);
    } finally {
      setPowerBusy(false);
    }
  }, [officeEnabled, summary]);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([summary.reload(), approvals.reload(), escalations.reload(), activity.reload()]);
    } finally {
      setRefreshing(false);
    }
  }, [summary, approvals, escalations, activity]);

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

  const focusRoom = useCallback((room, floorNo) => {
    if (!room) return;
    const f = Number(floorNo || room.floor || floor);
    setFloor(f);
    setRoomFocus({ id: room.id, floor: f, physicalOnly: Boolean(room.physical) });
    setView('room');
    setSearchOpen(false);
    searchInputRef.current?.blur();
    stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [floor]);

  const changeFloor = useCallback((next) => {
    setFloor(next);
    if (roomFocus && roomFocus.floor !== next) {
      setRoomFocus(null);
      if (view === 'room') setView('floor');
    }
  }, [roomFocus, view]);

  const changeView = useCallback((next) => {
    if (next === 'room') {
      const rooms = currentFloor.rooms || [];
      const room = rooms.find((r) => r.id === roomFocus?.id && roomFocus?.floor === currentFloor.number) || rooms[0];
      if (room) focusRoom(room, currentFloor.number);
      else setView('floor');
      return;
    }
    setView(next);
  }, [currentFloor, roomFocus, focusRoom]);

  const selectAgentFromSearch = (match) => {
    setFloor(match.floor);
    setRoomFocus({ id: match.roomId, floor: match.floor, physicalOnly: false });
    setView('room');
    setAgentId(match.agentId);
    setSearchOpen(false);
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Escape') {
      setSearchOpen(false);
      e.currentTarget.blur();
      return;
    }
    if (e.key === 'Enter') {
      if (searchMatches.agents.length) {
        e.preventDefault();
        selectAgentFromSearch(searchMatches.agents[0]);
      } else if (searchMatches.rooms.length) {
        e.preventDefault();
        focusRoom(searchMatches.rooms[0], searchMatches.rooms[0].floor);
      }
    }
  };

  const is3d = mode === '3d' && webgl;

  // Global keyboard shortcuts for fast 3D navigation.
  useEffect(() => {
    if (!is3d || possessing) return undefined;
    const onKey = (e) => {
      if (isEditable(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'r') {
        setAutoRotate(false);
        viewerRef.current?.reset();
      } else if (key === 't') {
        setAutoRotate(false);
        viewerRef.current?.top();
      } else if (key === 'f') {
        setExpanded((v) => !v);
      } else if (key === '+' || key === '=') {
        viewerRef.current?.dolly(0.8);
      } else if (key === '-') {
        viewerRef.current?.dolly(1.25);
      } else if (key === 'escape') {
        if (menuOpen) setMenuOpen(false);
        else if (selectedAgent) setAgentId(null);
        else if (expanded) setExpanded(false);
        else if (view === 'room') setView('floor');
        else if (view === 'floor') setView('company');
      } else if (/^[1-9]$/.test(key)) {
        const n = Number(key);
        if (floorOptions.some((f) => f.number === n)) {
          changeFloor(n);
          setView('floor');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [is3d, possessing, menuOpen, selectedAgent, expanded, view, floorOptions, changeFloor]);

  // Smooth zoom always dollies the camera without hijacking the active view.
  const zoomIn = () => viewerRef.current?.dolly(0.78);
  const zoomOut = () => viewerRef.current?.dolly(1.28);
  const rotate = (delta) => { setAutoRotate(false); viewerRef.current?.rotate(delta); };
  const isoView = () => { setAutoRotate(false); viewerRef.current?.iso(); };
  const frontView = () => { setAutoRotate(false); viewerRef.current?.front(); };
  const topView = () => { setAutoRotate(false); viewerRef.current?.top(); };
  const resetView = () => { setAutoRotate(false); viewerRef.current?.reset(); };

  const enterPossess = useCallback((id) => {
    if (!hasLayout) return;
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    setAgentId(null);
    setPossessing({ id });
  }, [hasLayout]);

  const officeProps = {
    summary: summary.data,
    floors,
    view,
    selectedFloor: currentFloor.number,
    roomFocus,
    reducedMotion: reduced,
    onAgent: setAgentId,
    onPossess: enterPossess,
    onRoom: focusRoom,
    onCabin: () => router.push('/approvals'),
    onBrain: () => router.push('/work'),
    pending: pendingCount,
    query: stateFilter ? '' : query,
    onShellMode: setShellMode,
    onSharedRooms: setSharedRooms,
  };

  const floorAgentCount = (currentFloor.rooms || []).reduce((n, r) => n + r.desks.length, 0);
  const showRoster = view !== 'company' || floors.length <= 1;

  // Filtered rooms for the roster panel (respects state filter & search query).
  const filteredRosterRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (currentFloor.rooms || []).map((room) => ({
      ...room,
      filteredDesks: room.desks.filter((d) => {
        if (stateFilter && d.state !== stateFilter) return false;
        if (q && !`${d.name} ${d.subject} ${d.state} ${room.name}`.toLowerCase().includes(q)) return false;
        return true;
      }),
    }));
  }, [currentFloor.rooms, stateFilter, query]);

  return (
    <Shell>
      <div className="office-home">
        <header className="office-topbar">
          <div>
            <h1>Virtual Office</h1>
            <p className="muted">Edulari AI instructors · live from the agent system</p>
          </div>
          <div className="office-controls">
            <div className="office-search-wrap" ref={searchWrapRef}>
              <input
                ref={searchInputRef}
                className="office-search"
                placeholder="Find agent or department…"
                value={query}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
                onKeyDown={handleSearchKeyDown}
                aria-label="Find agent or department"
              />
              {query ? (
                <button
                  type="button"
                  className="office-search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery('');
                    setSearchOpen(false);
                    searchInputRef.current?.blur();
                  }}
                >
                  ×
                </button>
              ) : null}
              {searchOpen && query.trim() ? (
                <div className="office-search-results" role="listbox" aria-label="Search results">
                  {searchMatches.rooms.map((r) => (
                    <button
                      type="button"
                      key={`room:${r.floor}:${r.id}`}
                      className="office-search-item"
                      onClick={() => focusRoom(r, r.floor)}
                    >
                      <span className="office-search-tag">Room</span>
                      <span className="office-search-main">
                        <strong>{r.name}</strong>
                        <small>Floor {r.floor} · {r.desks.length} agents</small>
                      </span>
                    </button>
                  ))}
                  {searchMatches.agents.map((a) => (
                    <button
                      type="button"
                      key={`agent:${a.agentId}`}
                      className="office-search-item"
                      onClick={() => selectAgentFromSearch(a)}
                    >
                      <span className={`dot dot-${a.state}`} aria-hidden="true" />
                      <span className="office-search-main">
                        <strong>{a.name}</strong>
                        <small>{a.roomName} · Floor {a.floor} · {STATE_LABELS[a.state] || a.state}</small>
                      </span>
                    </button>
                  ))}
                  {!searchMatches.agents.length && !searchMatches.rooms.length ? (
                    <div className="office-search-empty">No matching agents or rooms.</div>
                  ) : null}
                </div>
              ) : null}
            </div>
            <select value={view} onChange={(e) => changeView(e.target.value)} aria-label="Office view">
              <option value="company">Building</option>
              <option value="floor">Floor {currentFloor.number}</option>
              <option value="room">Room</option>
            </select>
            <button
              type="button"
              className={`office-power-btn${officeEnabled ? ' is-on' : ' is-off'}`}
              disabled={powerBusy}
              aria-pressed={officeEnabled}
              onClick={toggleOfficePower}
              title={officeEnabled ? 'Click to pause the entire office (all agents, CEO, manager)' : 'Click to wake up the office and resume tasks'}
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {HUD_ICONS.power}
              </svg>
              <span>{powerBusy ? 'Saving…' : officeEnabled ? 'Office ON' : 'Office OFF'}</span>
            </button>
            <select value={currentFloor.number} onChange={(e) => changeFloor(Number(e.target.value))} aria-label="Floor">
              {floorOptions.map((f) => (
                <option key={f.number} value={f.number}>
                  Floor {f.number}{f.label ? ` · ${f.label}` : ''}
                </option>
              ))}
            </select>
            <button type="button" className="btn-ghost" onClick={refreshAll} disabled={refreshing} title="Refresh office data">
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
            <button type="button" className="btn-ghost" onClick={() => switchMode(mode === '3d' ? '2d' : '3d')}>
              {mode === '3d' ? '2D map' : '3D office'}
            </button>
          </div>
        </header>

        <div className="office-counters">
          <Link href="/agents"><span><strong>{counters.agents ?? 0}</strong> agents</span></Link>
          <span><strong>{counters.working ?? 0}</strong> working now</span>
          <span><strong>{counters.blogsPublished ?? 0}</strong> blogs today</span>
          <Link href="/owner"><span><strong>{counters.pendingApprovals ?? 0}</strong> awaiting approval</span></Link>
          <span><strong>{money(counters.spendToday)}</strong> / {money(counters.globalCap)} spend today</span>
          <Link href="/activity"><span><strong>{counters.error ?? 0}</strong> agents in error</span></Link>
        </div>

        {!officeEnabled ? (
          <div className="office-paused-banner" role="status">
            <strong>Office system is OFF</strong> — all agents, CEO, Manager, and scheduled tasks are paused. Toggle <strong>Office ON</strong> above to wake everyone up.
          </div>
        ) : null}
        {summary.error ? (
          <p className="error">Could not reach the office server ({summary.error.message}). Showing last known state.</p>
        ) : null}
        {actionError ? <p className="error">{actionError.message}</p> : null}

        <div ref={stageRef} className={`office-stage office-stage--${mode}${expanded ? ' is-expanded' : ''}`}>
          {!possessing
            ? (is3d ? <Office3D {...officeProps} apiRef={viewerRef} /> : <Office2D {...officeProps} />)
            : <div className="office-possessing-placeholder" aria-hidden="true" />}

          {is3d && hasLayout ? (
            <div className="office-hud-top">
              <div className="office-hud-left">
                <nav className="office-breadcrumb" aria-label="Office location">
                  <button type="button" className={view === 'company' ? 'is-active' : ''} onClick={() => { setRoomFocus(null); setView('company'); }}>Building</button>
                  <span aria-hidden="true">/</span>
                  <button type="button" className={view === 'floor' ? 'is-active' : ''} onClick={() => { setRoomFocus(null); setView('floor'); }}>Floor {currentFloor.number}</button>
                  {focusedRoom ? (
                    <>
                      <span aria-hidden="true">/</span>
                      <button type="button" className={view === 'room' ? 'is-active' : ''} onClick={() => focusRoom(focusedRoom, focusedRoom.floor)}>
                        {focusedRoom.name}
                      </button>
                    </>
                  ) : null}
                </nav>
                <div className="office-live-pill" aria-label="Live office status">
                  <i className={`live-dot${summary.error ? ' is-err' : ''}`} />
                  <span>{counters.working ?? 0} active</span>
                  {counters.error > 0 ? <span className="pill-bad">· {counters.error} err</span> : null}
                  {counters.waiting > 0 ? <span className="pill-warn">· {counters.waiting} wait</span> : null}
                </div>
              </div>

              <div className="office-menu-wrap" ref={menuWrapRef}>
                <button
                  type="button"
                  className={`office-menu-trigger${menuOpen ? ' is-active' : ''}`}
                  aria-label="Office actions"
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  title="Camera & view actions"
                  onClick={() => setMenuOpen((v) => !v)}
                >
                  <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">
                    {HUD_ICONS.dots}
                  </svg>
                </button>
                {menuOpen ? (
                  <div className="office-menu-popover" role="menu" aria-label="Camera and view actions">
                    <div className="office-menu-section">Camera</div>
                    <button type="button" role="menuitem" onClick={zoomIn}>Zoom in <span>+</span></button>
                    <button type="button" role="menuitem" onClick={zoomOut}>Zoom out <span>-</span></button>
                    <button type="button" role="menuitem" onClick={() => rotate(-Math.PI / 4)}>Orbit left <span>Q</span></button>
                    <button type="button" role="menuitem" onClick={() => rotate(Math.PI / 4)}>Orbit right <span>E</span></button>
                    <div className="office-menu-divider" />
                    <div className="office-menu-section">Views</div>
                    <button type="button" role="menuitem" onClick={() => { isoView(); setMenuOpen(false); }}>Isometric view</button>
                    <button type="button" role="menuitem" onClick={() => { frontView(); setMenuOpen(false); }}>Front view</button>
                    <button type="button" role="menuitem" onClick={() => { topView(); setMenuOpen(false); }}>Top-down view <span>T</span></button>
                    <button type="button" role="menuitem" onClick={() => { resetView(); setMenuOpen(false); }}>Reset camera <span>R</span></button>
                    <div className="office-menu-divider" />
                    <div className="office-menu-section">Display</div>
                    <button type="button" role="menuitem" onClick={() => { setAutoRotate((v) => !v); setMenuOpen(false); }}>
                      Auto-rotate <span>{autoRotate ? 'ON' : 'OFF'}</span>
                    </button>
                    <button type="button" role="menuitem" onClick={() => { setShowShell((v) => !v); setMenuOpen(false); }}>
                      Building shell <span>{showShell ? 'ON' : 'OFF'}</span>
                    </button>
                    <button type="button" role="menuitem" onClick={() => { setExpanded((v) => !v); setMenuOpen(false); }}>
                      {expanded ? 'Exit fullscreen' : 'Expand fullscreen'} <span>F</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="office-hud-bottom">
            <div className="office-legend" aria-label="Agent state legend">
              {Object.entries(STATE_LABELS).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`office-legend-btn${stateFilter === key ? ' is-active' : ''}`}
                  aria-pressed={stateFilter === key}
                  onClick={() => setStateFilter((cur) => (cur === key ? null : key))}
                  title={`Filter roster by ${label}`}
                >
                  <i className={`dot dot-${key}`} /> {label}
                </button>
              ))}
            </div>
            {is3d && hasLayout ? (
              <div className="office-hint">
                Drag orbit · WASD/Right-drag pan · Q/E rotate · R reset · F expand
              </div>
            ) : null}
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
              {focusedRoom.desks.length ? (
                <div className="room-card-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => enterPossess(focusedRoom.desks[0].agentId)}
                  >
                    Walk inside 3D
                  </button>
                </div>
              ) : null}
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
              <div>
                <strong>Floor {currentFloor.number} roster</strong>
                {stateFilter ? (
                  <button type="button" className="roster-filter-clear" onClick={() => setStateFilter(null)}>
                    Showing {STATE_LABELS[stateFilter]} ×
                  </button>
                ) : null}
              </div>
              <span className="muted">{floorAgentCount} {floorAgentCount === 1 ? 'agent' : 'agents'} · {(currentFloor.rooms || []).length} {(currentFloor.rooms || []).length === 1 ? 'room' : 'rooms'}</span>
            </div>
            {filteredRosterRooms.length ? (
              <div className="roster-rooms">
                {filteredRosterRooms.map((room) => (
                  <div className={`roster-room${focusedRoom?.id === room.id && focusedRoom?.floor === currentFloor.number ? ' is-focused' : ''}`} key={room.id}>
                    <button type="button" className="roster-room-name" onClick={() => focusRoom(room, currentFloor.number)}>
                      {room.name} <span>· {room.filteredDesks.length}</span>
                    </button>
                    <div className="roster-chips">
                      {room.filteredDesks.map((desk) => (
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
                      {!room.filteredDesks.length ? <span className="muted roster-empty">Empty</span> : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="muted">No rooms yet. Create an agent to open a department room.</p>}
          </section>
        ) : null}

        {shellMode === 'real' && currentFloor.number === 1 && sharedRooms.length ? (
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
            <p className="muted">The hub assigns work to departments. Open <Link href="/activity">Activity</Link> or <Link href="/agents">Agents</Link>.</p>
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

        {selectedAgent ? (
          <AgentModal
            agent={selectedAgent}
            onClose={() => setAgentId(null)}
            onPossess={(id) => enterPossess(id)}
            onSaved={() => { summary.reload(); setAgentId(null); }}
          />
        ) : null}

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
