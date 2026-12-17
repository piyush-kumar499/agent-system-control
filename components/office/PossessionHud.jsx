'use client';

import { useRef, useState } from 'react';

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

export default function PossessionHud({
  activeChar, status, floorNumbers, floor, camMode, arrange, selectedLabel, controlsOpen,
  toggleControls, switchOpen, toggleSwitch, closeSwitch, switchQuery, setSwitchQuery,
  characters, hint, hover, fullscreen, inputRef,
  onCycleCam, onSit, onInteract, onToggleArrange, onResetLayout, onSwitchTo, onOpenAgent,
  onReturnGuide, onExit, onFloorChange, onToggleFullscreen,
}) {
  const isGuide = Boolean(activeChar?.isGuide);
  const camLabel = CAM_LABELS[camMode] || camMode;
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
              onChange={(e) => onFloorChange(Number(e.target.value))}
            >
              {floorNumbers.map((n) => <option key={n} value={n}>Floor {n}</option>)}
            </select>
          </label>
          {isGuide ? (
            <button type="button" className="possession-btn possession-btn--gold" aria-label="Return guide to gate" onClick={onReturnGuide}>
              Return guide to gate
            </button>
          ) : null}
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
        <aside className="possession-panel possession-controls" aria-label="Possession controls">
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
        <aside className="possession-panel possession-switcher" aria-label="Switch character">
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

      <Joystick inputRef={inputRef} />

      <div className="possession-touch-actions" role="group" aria-label="Touch actions">
        <button type="button" className="possession-touch-btn" aria-label="Touch sit or stand" onClick={onSit}>{status.seated ? 'Stand' : 'Sit'}</button>
        <button type="button" className="possession-touch-btn" aria-label="Touch interact" onClick={onInteract}>Interact</button>
        <button type="button" className="possession-touch-btn" aria-label="Touch cycle view" onClick={onCycleCam}>View</button>
        <button type="button" className={`possession-touch-btn${arrange ? ' is-active' : ''}`} aria-label="Touch arrange" onClick={onToggleArrange}>Arrange</button>
        <button type="button" className="possession-touch-btn" aria-label="Touch switch" onClick={toggleSwitch}>Switch</button>
        <button type="button" className="possession-touch-btn possession-touch-btn--exit" aria-label="Touch exit" onClick={onExit}>Exit</button>
      </div>
    </>
  );
}
