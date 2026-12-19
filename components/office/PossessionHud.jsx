'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

const CAM_LABELS = {
  shoulder: 'Over-the-shoulder',
  first: 'First person',
  follow: 'Full-body follow',
};

/* Touch joystick: writes a normalized vector into inputRef.current.joy. */
export function Joystick({ inputRef }) {
  const base = useRef();
  const active = useRef(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const update = (e) => {
    const el = base.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    setKnob({ x: dx, y: dy });
    inputRef.current.joy = { x: dx, y: -dy };
  };
  const end = (e) => {
    if (!active.current) return;
    active.current = false;
    try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    setKnob({ x: 0, y: 0 });
    inputRef.current.joy = { x: 0, y: 0 };
  };

  return (
    <div
      ref={base}
      className="possession-joystick"
      role="group"
      aria-label="Touch joystick"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        active.current = true;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        update(e);
      }}
      onPointerMove={(e) => { if (active.current) { e.stopPropagation(); update(e); } }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span className="possession-joystick-ring" aria-hidden="true" />
      <span
        className="possession-joystick-knob"
        aria-hidden="true"
        style={{ transform: `translate(${knob.x * 30}px, ${knob.y * 30}px)` }}
      />
    </div>
  );
}

/* ── Corner minimap: live floor plan with the controlled character ─────── */

function minimapFrame(world) {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  const add = (x, z) => {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  };
  for (const r of world.roomsInfo || []) {
    add(r.x0, r.z0);
    add(r.x1, r.z1);
  }
  if (world.gate) add(world.gate.x, world.gate.z);
  if (world.lift) add(world.lift.x, world.lift.z);
  for (const s of world.stairs || []) {
    add(s.x - s.w / 2, s.z - s.d / 2);
    add(s.x + s.w / 2, s.z + s.d / 2);
  }
  if (!Number.isFinite(x0)) {
    const b = world.bounds || { x0: -12, x1: 12, z0: -12, z1: 12 };
    x0 = b.x0; x1 = b.x1; z0 = b.z0; z1 = b.z1;
  }
  const pad = 1.1;
  x0 -= pad; x1 += pad; z0 -= pad; z1 += pad;
  return { x0, z0, w: Math.max(6, x1 - x0), h: Math.max(6, z1 - z0) };
}

function arrowPoints(x, z, heading, r) {
  const tip = [x + Math.sin(heading) * r, z + Math.cos(heading) * r];
  const left = [x + Math.sin(heading + 2.65) * r * 0.62, z + Math.cos(heading + 2.65) * r * 0.62];
  const right = [x + Math.sin(heading - 2.65) * r * 0.62, z + Math.cos(heading - 2.65) * r * 0.62];
  return `${tip[0]},${tip[1]} ${left[0]},${left[1]} ${right[0]},${right[1]}`;
}

export function PossessionMinimap({
  world, floor, status, pois, poseRef, liveRef, agentIds, ambientSeats, reducedMotion,
  path, dest, onPick, expanded, big, onExpand, progress,
}) {
  const frame = useMemo(() => minimapFrame(world), [world]);
  const activeRef = useRef();
  const roamerRefs = useRef(new Map());
  const liveState = useRef({ x: 0, z: 0, heading: 0, init: false, floor: null });
  const roamerState = useRef(new Map());
  const pathRef = useRef();
  const trailRef = useRef();
  const trailValue = useRef([]);
  const livePos = useRef({ x: 0, z: 0 });
  const rooms = world.roomsInfo || [];
  const pathValue = useRef(path);

  const setRoamerNode = (id, kind, el) => {
    const cur = roamerRefs.current.get(id) || {};
    cur[kind] = el;
    roamerRefs.current.set(id, cur);
  };

  useEffect(() => {
    pathValue.current = path;
  }, [path]);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const clampX = (x) => Math.min(Math.max(x, frame.x0 + 0.4), frame.x0 + frame.w - 0.4);
    const clampZ = (z) => Math.min(Math.max(z, frame.z0 + 0.4), frame.z0 + frame.h - 0.4);
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const dt = last ? Math.min(0.05, Math.max(0.001, (now - last) / 1000)) : 0.016;
      last = now;
      const p = poseRef?.current;
      const s = liveState.current;
      const activeEl = activeRef.current;
      if (p && p.floor === floor) {
        const tx = clampX(p.x);
        const tz = clampZ(p.z);
        const th = typeof p.heading === 'number' ? p.heading : 0;
        if (!s.init || s.floor !== floor) {
          s.x = tx; s.z = tz; s.heading = th; s.init = true; s.floor = floor;
        } else if (reducedMotion) {
          s.x = tx; s.z = tz; s.heading = th;
        } else {
          const k = 1 - Math.exp(-12 * dt);
          s.x += (tx - s.x) * k;
          s.z += (tz - s.z) * k;
          let dh = ((th - s.heading + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
          s.heading += dh * k;
        }
        livePos.current = { x: s.x, z: s.z };
        if (activeEl) activeEl.setAttribute('points', arrowPoints(s.x, s.z, s.heading, big ? 0.62 : 0.52));
      } else {
        s.init = false;
        if (activeEl) activeEl.setAttribute('points', '');
      }
      // Path preview: the live character, then the planned waypoints. The part
      // already walked is drawn dim so the remaining route is obvious.
      const route = pathValue.current;
      if (route && route.length) {
        const trail = trailValue.current;
        const tail = trail[trail.length - 1];
        if (!tail || Math.hypot(livePos.current.x - tail.x, livePos.current.z - tail.z) > 0.28) {
          trail.push({ x: livePos.current.x, z: livePos.current.z });
          if (trail.length > 180) trail.shift();
        }
      } else if (trailValue.current.length) {
        trailValue.current = [];
      }
      if (pathRef.current) {
        if (route && route.length) {
          const pts = [livePos.current, ...route].map((pt) => `${pt.x.toFixed(3)},${pt.z.toFixed(3)}`).join(' ');
          pathRef.current.setAttribute('points', pts);
        } else {
          pathRef.current.setAttribute('points', '');
        }
      }
      if (trailRef.current) {
        const tr = trailValue.current;
        if (tr && tr.length) {
          trailRef.current.setAttribute('points', tr.map((pt) => `${pt.x.toFixed(3)},${pt.z.toFixed(3)}`).join(' '));
        } else {
          trailRef.current.setAttribute('points', '');
        }
      }
      // Other characters stream their live poses into liveRef each frame.
      for (const id of agentIds || []) {
        const node = roamerRefs.current.get(id);
        if (!node) continue;
        const live = liveRef?.current?.get(id);
        if (!live) {
          if (node.poly) node.poly.setAttribute('points', '');
          if (node.dot) node.dot.setAttribute('r', 0);
          continue;
        }
        const tx = clampX(live.x);
        const tz = clampZ(live.z);
        const th = typeof live.heading === 'number' ? live.heading : 0;
        let rs = roamerState.current.get(id);
        if (!rs) { rs = { x: tx, z: tz, heading: th }; roamerState.current.set(id, rs); }
        if (reducedMotion) {
          rs.x = tx; rs.z = tz; rs.heading = th;
        } else {
          const k = 1 - Math.exp(-10 * dt);
          rs.x += (tx - rs.x) * k;
          rs.z += (tz - rs.z) * k;
          let dh = ((th - rs.heading + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
          rs.heading += dh * k;
        }
        if (node.poly) {
          node.poly.setAttribute('points', arrowPoints(rs.x, rs.z, rs.heading, big ? 0.46 : 0.4));
          node.poly.setAttribute('transform', '');
        }
        if (node.dot) {
          node.dot.setAttribute('cx', rs.x.toFixed(3));
          node.dot.setAttribute('cy', rs.z.toFixed(3));
          node.dot.setAttribute('r', big ? 0.24 : 0.2);
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [frame, floor, poseRef, liveRef, agentIds, reducedMotion, big]);

  const svgRef = useRef();
  const pickAt = (e) => {
    if (!onPick || !svgRef.current) return;
    const svg = svgRef.current;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;
    const local = pt.matrixTransform(ctm.inverse());
    onPick({ x: local.x, z: local.y });
  };

  return (
    <div
      className={`possession-minimap${big ? ' is-expanded' : ''}${onExpand ? ' is-openable' : ''}`}
      aria-label={`Minimap · Floor ${floor}`}
      onClick={onExpand ? (e) => { if (!e.target.closest('.possession-map-btn')) onExpand(); } : undefined}
    >
      <div className="possession-minimap-head">
        <strong>Floor {floor}</strong>
        <span>{status?.loc || 'Office'}</span>
        {onExpand ? (
          <button
            type="button"
            className="possession-map-btn"
            aria-label={expanded ? 'Close map' : 'Expand map'}
            title={expanded ? 'Close map' : 'Expand map'}
            onClick={onExpand}
          >
            {expanded ? '⤡' : '⤢'}
          </button>
        ) : null}
      </div>
      <svg
        ref={svgRef}
        viewBox={`${frame.x0} ${frame.z0} ${frame.w} ${frame.h}`}
        preserveAspectRatio="xMidYMid meet"
        className={onPick ? 'is-pickable' : ''}
        onClick={pickAt}
        role={onPick ? 'button' : undefined}
        aria-label={onPick ? 'Choose a destination on the floor map' : undefined}
      >
        <rect x={frame.x0} y={frame.z0} width={frame.w} height={frame.h} rx={0.35} className="mm-frame" />
        {world.openPlan ? (
          <>
            {world.slab ? (
              <rect
                x={world.slab.x0 + 0.12}
                y={world.slab.z0 + 0.12}
                width={Math.max(0.2, world.slab.x1 - world.slab.x0 - 0.24)}
                height={Math.max(0.2, world.slab.z1 - world.slab.z0 - 0.24)}
                rx={0.3}
                className="mm-open-floor"
              />
            ) : null}
            {rooms.map((room) => (
              <text
                key={`z-${room.id || room.name}`}
                x={(room.x0 + room.x1) / 2}
                y={(room.z0 + room.z1) / 2 + 0.22}
                className="mm-zone-label"
              >
                {room.name || ''}
              </text>
            ))}
          </>
        ) : (
          <>
            {world.corridor ? (
              <rect
                x={world.slab?.x0 ?? frame.x0}
                y={world.corridor.z0}
                width={Math.max(0, (world.slab?.x1 ?? frame.x0 + frame.w) - (world.slab?.x0 ?? frame.x0))}
                height={Math.max(0, world.corridor.z1 - world.corridor.z0)}
                className="mm-corridor"
              />
            ) : null}
            {rooms.map((room) => {
              const w = room.x1 - room.x0;
              const h = room.z1 - room.z0;
              const corridor = /corridor/i.test(room.name || '');
              return (
                <g key={`${room.id || room.name}-${room.x0}`}>
                  <rect x={room.x0} y={room.z0} width={w} height={h} className={corridor ? 'mm-room mm-corridor-room' : 'mm-room'} />
                  {w > 3.2 && h > 2.2 ? (
                    <text x={(room.x0 + room.x1) / 2} y={(room.z0 + room.z1) / 2 + 0.22} className="mm-label">
                      {(room.name || '').split(' ')[0]}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </>
        )}
        {(world.stairs || []).map((s) => (
          <g key={s.id}>
            <circle cx={s.x} cy={s.z} r={0.42} className={s.dir === 'up' ? 'mm-stair mm-stair-up' : 'mm-stair mm-stair-down'} />
            <text x={s.x} y={s.z + 0.22} className="mm-marker">{s.dir === 'up' ? '↑' : '↓'}</text>
          </g>
        ))}
        {world.lift ? (
          <g>
            <circle cx={world.lift.x} cy={world.lift.z} r={0.42} className="mm-lift" />
            <text x={world.lift.x} y={world.lift.z + 0.22} className="mm-marker">L</text>
          </g>
        ) : null}
        {floor === 1 && world.gate ? (
          <g>
            <circle cx={world.gate.x} cy={world.gate.z} r={0.42} className="mm-gate" />
            <text x={world.gate.x} y={world.gate.z + 0.22} className="mm-marker">G</text>
          </g>
        ) : null}
        {(ambientSeats || []).map((s) => (
          <circle key={`a-${s.id}`} cx={s.x} cy={s.z} r={0.17} className="mm-ambient" />
        ))}
        {(pois || []).map((p) => (
          <circle
            key={p.id}
            cx={p.x}
            cy={p.z}
            r={0.26}
            className={p.isGuide ? 'mm-poi mm-poi-guide' : 'mm-poi'}
          />
        ))}
        {(agentIds || []).map((id) => (
          <g key={`r-${id}`}>
            <circle
              ref={(el) => setRoamerNode(id, 'dot', el)}
              cx={frame.x0 + frame.w / 2}
              cy={frame.z0 + frame.h / 2}
              r={0}
              className="mm-roamer-dot"
            />
            <polygon
              ref={(el) => setRoamerNode(id, 'poly', el)}
              points=""
              className="mm-roamer"
            />
          </g>
        ))}
        {dest ? (
          <g className="mm-dest" aria-hidden="true">
            <circle cx={dest.x} cy={dest.z} r={0.36} className="mm-dest-ring" />
            <circle cx={dest.x} cy={dest.z} r={0.13} className="mm-dest-dot" />
          </g>
        ) : null}
        <polyline ref={trailRef} points="" className="mm-trail" />
        <polyline ref={pathRef} points="" className="mm-path" />
        <polygon ref={activeRef} points="" className="mm-active" />
      </svg>
    </div>
  );
}

export default function PossessionHud({
  activeChar, status, floorNumbers, floor, camMode, arrange, selectedLabel, controlsOpen,
  toggleControls, switchOpen, toggleSwitch, closeSwitch, switchQuery, setSwitchQuery,
  characters, hint, hover, fullscreen, inputRef, world, pois, poseRef, liveRef, agentIds, ambientSeats, reducedMotion,
  onCycleCam, onSit, onInteract, onToggleArrange, onResetLayout, onSwitchTo, onOpenAgent,
  onReturnGuide, onExit, onFloorChange, onToggleFullscreen,
  mapOpen, setMapOpen, mapDest, mapPath, mapWalk, mapProgress, mapLength, onMapPick, onMapStart, onMapStop,
  meetings, meetingActive, onMeeting, onMeetingEnd, exterior, onToggleExterior,
}) {
  const isGuide = Boolean(activeChar?.isGuide);
  const camLabel = CAM_LABELS[camMode] || camMode;
  const [showJoy, setShowJoy] = useState(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem('agent_office_show_joystick');
    return saved === null ? true : saved === '1';
  });
  const toggleJoy = () => {
    setShowJoy((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') window.localStorage.setItem('agent_office_show_joystick', next ? '1' : '0');
      if (!next && inputRef?.current?.joy) {
        inputRef.current.joy.x = 0;
        inputRef.current.joy.y = 0;
      }
      return next;
    });
  };
  const filteredChars = characters.filter((c) => {
    const q = switchQuery.trim().toLowerCase();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || (c.sub || '').toLowerCase().includes(q);
  });

  return (
    <>
      <div className="possession-top">
        <div className="possession-id">
          <button
            type="button"
            className={`possession-chip${isGuide ? ' is-guide' : ''}`}
            aria-label="Controls"
            aria-expanded={controlsOpen}
            onClick={toggleControls}
          >
            <span className="possession-avatar" aria-hidden="true">{isGuide ? 'G' : (activeChar?.name || '?').slice(0, 1)}</span>
            <span className="possession-id-text">
              <strong>{activeChar?.name || 'Character'}</strong>
              <small>
                {isGuide ? 'Office Guide' : (activeChar?.subject || 'AI instructor')}
                {' · '}
                {status.loc || 'Office'}
                {' · '}Floor {floor}
                {status.seated ? ' · seated' : ''}
              </small>
            </span>
          </button>
        </div>
        <div className="possession-top-actions">
          <label className="possession-floor-pick">
            <span>Go to floor</span>
            <select
              aria-label="Go to floor"
              value={floor}
              onChange={(e) => { onFloorChange(Number(e.target.value)); e.currentTarget.blur(); }}
            >
              {floorNumbers.map((n) => <option key={n} value={n}>Floor {n}</option>)}
            </select>
          </label>
          {meetings ? (
            <div className="possession-meetings" role="group" aria-label="Call people together">
              {meetings.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className={`possession-btn possession-btn--meet${meetingActive === m.key ? ' is-active' : ''}`}
                  aria-label={`${m.label} (gather agents)`}
                  title={`${m.label} · walk everyone to ${m.roomName}`}
                  onClick={() => onMeeting(m.key)}
                >
                  {m.label}
                </button>
              ))}
              {meetingActive ? (
                <button type="button" className="possession-btn possession-btn--end" aria-label="End meeting" onClick={onMeetingEnd}>
                  End
                </button>
              ) : null}
            </div>
          ) : null}
          {isGuide ? (
            <button type="button" className="possession-btn possession-btn--gold" aria-label="Return guide to gate" onClick={onReturnGuide}>
              Return guide to gate
            </button>
          ) : null}
          <button
            type="button"
            className={`possession-icon-btn${showJoy ? ' is-active' : ''}`}
            aria-label={showJoy ? 'Hide joystick' : 'Show joystick'}
            aria-pressed={showJoy}
            title={showJoy ? 'Hide on-screen joystick' : 'Show on-screen joystick'}
            onClick={toggleJoy}
          >
            {showJoy ? 'Pad ON' : 'Pad OFF'}
          </button>
          <button
            type="button"
            className={`possession-icon-btn${exterior ? ' is-active' : ''}`}
            aria-label={exterior ? 'Hide building exterior' : 'Show building exterior'}
            aria-pressed={Boolean(exterior)}
            title={exterior ? 'Showing the full building · click for inside view' : 'Show the full building exterior'}
            onClick={onToggleExterior}
          >
            {exterior ? 'Building' : 'Inside'}
          </button>
          <button
            type="button"
            className={`possession-icon-btn${switchOpen ? ' is-active' : ''}`}
            aria-label="Character switcher"
            aria-expanded={switchOpen}
            title="Switch character (Tab)"
            onClick={toggleSwitch}
          >
            Switch
          </button>
          <button
            type="button"
            className="possession-icon-btn"
            aria-label="Fullscreen"
            title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            onClick={onToggleFullscreen}
          >
            {fullscreen ? '⤢' : '⛶'}
          </button>
          <button type="button" className="possession-icon-btn possession-icon-btn--exit" aria-label="Exit possession" onClick={onExit}>
            Exit
          </button>
        </div>
      </div>

      <div className="possession-desktop-hint">
        WASD / arrows walk · Shift run · drag to look · E sit / interact · F arrange · V camera · Tab switch · Esc exit
      </div>

      {arrange ? (
        <div className="possession-arrange-bar" role="status">
          <strong>Arrange mode</strong>
          <span>{selectedLabel ? `Selected: ${selectedLabel} — drag to move, use the round handles to rotate` : 'Click furniture to select · drag it along the floor'}</span>
          <button type="button" className="possession-btn" aria-label="Reset layout" onClick={onResetLayout}>Reset layout</button>
        </div>
      ) : null}

      {hint ? <div className="possession-toast" role="status">{hint}</div> : null}

      {hover ? (
        <div
          className="possession-tooltip"
          role="tooltip"
          style={{
            left: Math.min(Math.max(12, hover.x + 16), (typeof window !== 'undefined' ? window.innerWidth : 1200) - 260),
            top: Math.max(12, hover.y - 16),
          }}
        >
          <strong>{hover.title}</strong>
          {hover.sub ? <span>{hover.sub}</span> : null}
        </div>
      ) : null}

      {controlsOpen ? (
        <aside className="possession-panel possession-panel--controls possession-controls" aria-label="Possession controls">
          <div className="possession-panel-head">
            <div>
              <strong>Controls</strong>
              <span>{activeChar?.name || 'Character'}</span>
            </div>
            <button type="button" className="possession-panel-close" aria-label="Close controls" onClick={toggleControls}>×</button>
          </div>
          <div className="possession-control-grid">
            <button type="button" className="possession-ctrl" aria-label="Cycle camera view" onClick={onCycleCam}>
              <span className="possession-ctrl-key">V</span>
              <span><strong>Cycle camera view</strong><small>{camLabel}</small></span>
            </button>
            <button type="button" className="possession-ctrl" aria-label="Sit or stand" onClick={onSit}>
              <span className="possession-ctrl-key">E</span>
              <span><strong>Sit or stand</strong><small>{status.seated ? 'Stand up from the seat' : 'Sit on a nearby seat'}</small></span>
            </button>
            <button type="button" className="possession-ctrl" aria-label="Interact" onClick={onInteract}>
              <span className="possession-ctrl-key">E</span>
              <span><strong>Interact</strong><small>Seats and doors</small></span>
            </button>
            <button type="button" className="possession-ctrl" aria-label="Arrange mode" onClick={onToggleArrange}>
              <span className="possession-ctrl-key">F</span>
              <span><strong>{arrange ? 'Exit arrange mode' : 'Arrange furniture'}</strong><small>Move and rotate every prop</small></span>
            </button>
            <button type="button" className="possession-ctrl" aria-label="Switch character" onClick={() => { toggleControls(); toggleSwitch(); }}>
              <span className="possession-ctrl-key">Tab</span>
              <span><strong>Switch character</strong><small>Guide and all agents</small></span>
            </button>
            {!isGuide ? (
              <button type="button" className="possession-ctrl" aria-label="Agent details" onClick={() => onOpenAgent(activeChar.id)}>
                <span className="possession-ctrl-key">i</span>
                <span><strong>Agent details</strong><small>Open the full agent panel</small></span>
              </button>
            ) : (
              <button type="button" className="possession-ctrl" aria-label="Return guide to gate (panel)" onClick={onReturnGuide}>
                <span className="possession-ctrl-key">⌂</span>
                <span><strong>Return guide to gate</strong><small>Back to the main entrance</small></span>
              </button>
            )}
            <button type="button" className="possession-ctrl" aria-label="Exit possession (panel)" onClick={onExit}>
              <span className="possession-ctrl-key">Esc</span>
              <span><strong>Exit possession</strong><small>Leave the character parked here</small></span>
            </button>
          </div>
        </aside>
      ) : null}

      {switchOpen ? (
        <aside className="possession-panel possession-panel--switcher possession-switcher" aria-label="Switch character">
          <div className="possession-panel-head">
            <div>
              <strong>Switch character</strong>
              <span>Click any character in the office, or pick below</span>
            </div>
            <button type="button" className="possession-panel-close" aria-label="Close switcher" onClick={closeSwitch}>×</button>
          </div>
          <input
            className="possession-search"
            aria-label="Search characters"
            placeholder="Search agents…"
            value={switchQuery}
            onChange={(e) => setSwitchQuery(e.target.value)}
          />
          <div className="possession-switch-list">
            {filteredChars.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`possession-switch-row${c.id === activeChar?.id ? ' is-current' : ''}${c.isGuide ? ' is-guide' : ''}`}
                aria-label={`Take over ${c.name}`}
                onClick={() => onSwitchTo(c.id)}
              >
                <span className={`possession-dot${c.isGuide ? ' is-guide' : ''}`} aria-hidden="true" />
                <span className="possession-switch-main">
                  <strong>{c.name}</strong>
                  <small>{c.sub}</small>
                </span>
                {c.id === activeChar?.id ? <span className="possession-current-tag">Now</span> : null}
              </button>
            ))}
            {!filteredChars.length ? <p className="muted">No matching characters.</p> : null}
          </div>
        </aside>
      ) : null}

      <PossessionMinimap
        world={world}
        floor={floor}
        status={status}
        pois={pois}
        poseRef={poseRef}
        liveRef={liveRef}
        agentIds={agentIds}
        ambientSeats={ambientSeats}
        reducedMotion={reducedMotion}
        path={mapPath}
        dest={mapDest}
        expanded={mapOpen}
        progress={mapProgress}
        onExpand={() => setMapOpen((v) => !v)}
      />

      {mapOpen ? (
        <div
          className="possession-map-backdrop"
          role="presentation"
          onClick={(e) => { if (e.target === e.currentTarget) setMapOpen(false); }}
        >
          <section className="possession-map-panel" aria-label={`Floor ${floor} map`}>
            <header className="possession-map-head">
              <div>
                <strong>Floor {floor} map</strong>
                <span>{status.loc || 'Office'} · click any open spot to plan a walk</span>
              </div>
              <button type="button" className="possession-panel-close" aria-label="Close map" onClick={() => setMapOpen(false)}>×</button>
            </header>
            <div className="possession-map-body">
              <PossessionMinimap
                world={world}
                floor={floor}
                status={status}
                pois={pois}
                poseRef={poseRef}
                liveRef={liveRef}
                agentIds={agentIds}
                ambientSeats={ambientSeats}
                reducedMotion={reducedMotion}
                path={mapPath}
                dest={mapDest}
                onPick={onMapPick}
                big
              />
              <aside className="possession-map-side">
                <div className="possession-map-legend">
                  <span><i className="lg lg-active" /> You</span>
                  <span><i className="lg lg-agent" /> Agents</span>
                  <span><i className="lg lg-ambient" /> At desks</span>
                  <span><i className="lg lg-stair" /> Stairs</span>
                  <span><i className="lg lg-lift" /> Lift</span>
                  <span><i className="lg lg-path" /> Route</span>
                </div>
                <p className="possession-map-note">
                  {mapWalk
                    ? `Walking · ${Math.round((mapProgress || 0) * 100)}% of ${Math.round(mapLength || 0)} m. The route shortens as you move.`
                    : mapDest
                      ? `Destination selected (${Math.round(mapLength || 0)} m). Start to walk the route, or pick another spot.`
                      : 'No destination yet — walking stays manual (WASD / joystick).'}
                </p>
                <div className="possession-map-actions">
                  <button
                    type="button"
                    className="possession-btn possession-btn--start"
                    aria-label="Start walking the path"
                    disabled={!mapDest || mapWalk}
                    onClick={onMapStart}
                  >
                    {mapWalk ? 'Walking…' : 'Start'}
                  </button>
                  <button
                    type="button"
                    className="possession-btn possession-btn--stop"
                    aria-label="Stop walking"
                    disabled={!mapWalk}
                    onClick={onMapStop}
                  >
                    Stop
                  </button>
                </div>
              </aside>
            </div>
          </section>
        </div>
      ) : null}

      {showJoy ? (
        <>
          <Joystick inputRef={inputRef} />

          <div className="possession-touch-actions" role="group" aria-label="Touch actions">
            <button type="button" className="possession-touch-btn" aria-label="Touch sit or stand" onClick={onSit}>{status.seated ? 'Stand' : 'Sit'}</button>
            <button type="button" className="possession-touch-btn" aria-label="Touch interact" onClick={onInteract}>Interact</button>
            <button type="button" className="possession-touch-btn" aria-label="Touch open map" onClick={() => setMapOpen(true)}>Map</button>
            <button type="button" className="possession-touch-btn" aria-label="Touch cycle view" onClick={onCycleCam}>View</button>
            <button type="button" className={`possession-touch-btn${arrange ? ' is-active' : ''}`} aria-label="Touch arrange" onClick={onToggleArrange}>Arrange</button>
            <button type="button" className="possession-touch-btn" aria-label="Touch switch" onClick={toggleSwitch}>Switch</button>
            <button type="button" className="possession-touch-btn possession-touch-btn--exit" aria-label="Touch exit" onClick={onExit}>Exit</button>
          </div>
        </>
      ) : null}
    </>
  );
}
