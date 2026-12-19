'use client';

/*
 * Possession mode: take control of the Office Guide or any agent and walk the
 * office. Client-only; furniture and parked poses live in localStorage.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import OFFICE_LAYOUT from '../../public/office-assets/layout.json';
import { STATE_LABELS } from '@/lib/office';
import { mapRealRooms } from './Office3D';
import PossessionHud from './PossessionHud';
import PossessionScene from './PossessionScene';
import { createAgentSim, meetingSpots } from './possessionSim';
import { planPath, nearestWalkable } from './possessionNav';
import { computeBlockersByFloor, computeBoot } from './possessionBoot';
import {
  applyOverrides, blockersFor, buildWorlds, findFreeNear, persistLayoutStore, persistParkedStore,
  standFor, startFor,
} from './possessionWorld';

const MOVE_CODES = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ShiftLeft', 'ShiftRight',
]);

const OFFICE_LAYOUT_SAFE = OFFICE_LAYOUT;
function isTypingTarget(t) {
  if (!t) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

export default function Possession({
  floors, agents, reducedMotion, initialId, initialFloor, modalOpen, onOpenAgent, onExit,
}) {
  const safeFloors = useMemo(() => (floors?.length ? floors : [{ number: 1, rooms: [] }]), [floors]);
  const serverFloors = useMemo(() => safeFloors.filter((f) => !f.synthetic), [safeFloors]);

  const mapping = useMemo(
    () => (serverFloors.length === 1 && agents.length <= 25
      ? mapRealRooms(OFFICE_LAYOUT_SAFE, serverFloors[0]?.rooms || [])
      : null),
    [serverFloors, agents.length],
  );
  const shell = mapping ? 'real' : 'proc';
  const worlds = useMemo(
    () => buildWorlds({ shell, floors: safeFloors, mapping }),
    [shell, safeFloors, mapping],
  );
  const floorNumbers = useMemo(() => [...worlds.keys()].sort((a, b) => a - b), [worlds]);
  const agentsById = useMemo(() => new Map(agents.map((a) => [a.agentId, a])), [agents]);
  const validIds = useMemo(() => new Set(['guide', ...agents.map((a) => a.agentId)]), [agents]);

  const bootRef = useRef(null);
  if (!bootRef.current) {
    bootRef.current = computeBoot({
      worlds,
      floorNumbers,
      agents,
      validIds,
      shell,
      initialId,
      initialFloor,
    });
  }
  const boot = bootRef.current;

  const [parked, setParked] = useState(boot.parked);
  const [layoutStore, setLayoutStore] = useState(boot.layoutStore);
  const [activeId, setActiveId] = useState(boot.activeId);
  const [floor, setFloor] = useState(boot.floor);
  const [spawn, setSpawn] = useState(boot.spawn);
  const spawnKeyRef = useRef(1);

  const [status, setStatus] = useState({ loc: '', seated: false, itemId: null });
  const [camMode, setCamMode] = useState('shoulder');
  const [arrange, setArrange] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [switchQuery, setSwitchQuery] = useState('');
  const [hint, setHint] = useState('');
  const [hover, setHover] = useState(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [mapFloor, setMapFloor] = useState(boot.floor);
  const [mapDest, setMapDest] = useState(null);
  const [mapPath, setMapPath] = useState(null);
  const [mapWalk, setMapWalk] = useState(false);
  const [mapProgress, setMapProgress] = useState(null);
  const [mapLength, setMapLength] = useState(0);
  const [meetingKey, setMeetingKey] = useState(null);
  const [exterior, setExterior] = useState(false);
  const walkCmdRef = useRef({ active: false, path: [], idx: 0 });
  const pendingCrossFloorRef = useRef(null);
  const mapRef = useRef(null);

  const rootRef = useRef(null);
  const poseRef = useRef({
    x: boot.spawn.x, z: boot.spawn.z, floor: boot.floor, heading: boot.spawn.heading, seatedItemId: null,
  });
  // Live poses of the ambient population (written each frame; read by the minimap).
  const liveRef = useRef(new Map());
  const inputRef = useRef({
    keys: new Set(), joy: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, cmd: { sit: 0, interact: 0 },
  });
  const hintTimer = useRef(null);
  const actionsRef = useRef({});
  const modalRef = useRef(Boolean(modalOpen));
  modalRef.current = Boolean(modalOpen);

  const world = worlds.get(floor) || worlds.get(floorNumbers[0]);
  const rawOverrides = layoutStore?.[shell]?.[String(world.floor)] || {};
  const items = useMemo(
    () => applyOverrides(world.items, rawOverrides, world.bounds),
    [world, rawOverrides],
  );
  const blockers = useMemo(() => blockersFor(world, items), [world, items]);

  const activeChar = useMemo(() => {
    if (activeId === 'guide') {
      return { id: 'guide', name: 'Office Guide', subject: 'Front gate host', isGuide: true };
    }
    const a = agentsById.get(activeId);
    return {
      id: activeId,
      name: a?.name || 'AI instructor',
      subject: a?.subject || 'AI instructor',
      isGuide: false,
    };
  }, [activeId, agentsById]);

  const parkedIds = useMemo(() => new Set(Object.keys(parked)), [parked]);

  const parkedHere = useMemo(() => {
    const out = [];
    for (const [id, pose] of Object.entries(parked)) {
      if (id === 'guide' || id === activeId) continue;
      if (!pose || pose.floor !== world.floor) continue;
      if (!agentsById.has(id)) continue;
      const a = agentsById.get(id);
      out.push({ id, pose, char: { id, name: a?.name || 'AI instructor', isGuide: false } });
    }
    return out;
  }, [parked, activeId, world, agentsById]);

  const guidePose = useMemo(() => {
    if (parked.guide && worlds.has(parked.guide.floor)) return parked.guide;
    const f = worlds.has(1) ? 1 : floorNumbers[0];
    const w = worlds.get(f);
    return { floor: f, x: w.gate.x, z: w.gate.z, heading: w.gate.heading };
  }, [parked, worlds, floorNumbers]);

  const occupiedChairs = useMemo(() => {
    const s = new Set();
    for (const seat of world.seats || []) {
      if (seat.agentId === activeId || parkedIds.has(seat.agentId)) continue;
      if (seat.chairId) s.add(seat.chairId);
    }
    return s;
  }, [world, activeId, parkedIds]);

  // One independent behaviour scheduler per floor; it replaces the old shared
  // roamer paths so every character owns its own pose, chair and animation.
  const sim = useMemo(
    () => createAgentSim({
      world,
      agents,
      activeId,
      plan: (from, to) => planPath(world, blockers, from, to),
    }),
    // Rebuild when the floor, layout or control target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world, agents, activeId, layoutStore],
  );
  useEffect(() => () => { liveRef.current.clear(); }, []);

  // Real-shell attendees are static GLB seats; procedural floors stream live
  // poses through liveRef instead, so only the real shell needs ambient dots.
  const ambientSeats = useMemo(() => {
    if (shell !== 'proc') return [];
    const out = [];
    const seen = new Set();
    for (const seat of world.seats || []) {
      if (!seat.agentId || seen.has(seat.agentId)) continue;
      if (seat.agentId === activeId || parkedIds.has(seat.agentId)) continue;
      seen.add(seat.agentId);
      out.push({ id: seat.agentId, x: seat.x, z: seat.z });
    }
    return out;
  }, [shell, world, activeId, parkedIds]);

  const meetSpots = useMemo(() => meetingSpots(world), [world]);

  const agentIds = useMemo(
    () => [...sim.state.values()].filter((st) => st.agent).map((st) => st.id),
    [sim],
  );

  const minimapPois = useMemo(() => {
    const out = [];
    for (const [id, p] of Object.entries(parked)) {
      if (id === activeId || p?.floor !== world.floor) continue;
      out.push({ id, x: p.x, z: p.z, isGuide: id === 'guide' });
    }
    if (activeId !== 'guide' && guidePose.floor === world.floor) {
      out.push({ id: 'guide', x: guidePose.x, z: guidePose.z, isGuide: true });
    }
    return out;
  }, [parked, activeId, world, guidePose]);

  const characters = useMemo(() => {
    const list = [{ id: 'guide', name: 'Office Guide', sub: 'Front gate host · non-agent', isGuide: true }];
    for (const a of agents) {
      const state = STATE_LABELS[a.state] || a.state || 'idle';
      list.push({
        id: a.agentId,
        name: a.name,
        sub: `${state}${a.subject ? ` · ${a.subject}` : ''}${parked[a.agentId] ? ` · parked F${parked[a.agentId].floor}` : ''}`,
        isGuide: false,
      });
    }
    return list;
  }, [agents, parked]);

  /* ── Callbacks ──────────────────────────────────────────────────────── */

  const showHint = useCallback((msg) => {
    if (!msg) return;
    setHint(msg);
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHint(''), 2200);
  }, []);

  const handleStatus = useCallback((info) => {
    setStatus((prev) => (
      prev.loc === info.loc && prev.seated === info.seated && prev.itemId === info.itemId
        ? prev
        : { loc: info.loc, seated: info.seated, itemId: info.itemId }
    ));
  }, []);

  const cycleCam = useCallback(() => {
    setCamMode((m) => (m === 'shoulder' ? 'first' : m === 'first' ? 'follow' : 'shoulder'));
  }, []);

  const queue = useCallback((name) => {
    inputRef.current.cmd[name] += 1;
  }, []);

  const currentPose = useCallback(() => {
    const p = poseRef.current;
    const sameFloor = p && p.floor === floor;
    let x = sameFloor ? p.x : spawn.x;
    let z = sameFloor ? p.z : spawn.z;
    let heading = sameFloor ? p.heading : spawn.heading;
    const f = worlds.has(floor) ? floor : world.floor;
    let seatedItemId = sameFloor ? p.seatedItemId : null;
    if (seatedItemId) {
      const it = items.find((i) => i.id === seatedItemId);
      seatedItemId = null;
      if (it) {
        const sp = standFor(it);
        const near = findFreeNear(sp.x, sp.z, 0.31, blockers.filter((b) => b.itemId !== it.id), world.bounds);
        x = near.x; z = near.z; heading = sp.rot;
      }
    }
    return { floor: f, x, z, heading };
  }, [floor, worlds, world, items, blockers, spawn]);

  const toggleArrange = useCallback(() => {
    if (modalRef.current) return;
    inputRef.current.keys.clear();
    inputRef.current.joy = { x: 0, y: 0 };
    setArrange((v) => {
      if (v) { setSelectedId(null); setHover(null); }
      return !v;
    });
    setControlsOpen(false);
    setSwitchOpen(false);
  }, []);

  const toggleControls = useCallback(() => {
    setControlsOpen((v) => !v);
    setSwitchOpen(false);
  }, []);

  const toggleSwitch = useCallback(() => {
    inputRef.current.keys.clear();
    inputRef.current.joy = { x: 0, y: 0 };
    setSwitchOpen((v) => !v);
    setControlsOpen(false);
    setHover(null);
  }, []);

  const closeSwitch = useCallback(() => setSwitchOpen(false), []);

  /* ── Map: pick a destination, plan a route, walk it ─────────────────── */

  const stopWalk = useCallback((quiet) => {
    if (walkCmdRef.current) {
      walkCmdRef.current.active = false;
      walkCmdRef.current.path = [];
      walkCmdRef.current.idx = 0;
      walkCmdRef.current.progress = 0;
      walkCmdRef.current.total = 0;
      walkCmdRef.current.stuck = 0;
      walkCmdRef.current.pose = null;
    }
    if (!quiet) pendingCrossFloorRef.current = null;
    setMapWalk(false);
    setMapProgress(null);
    if (!quiet) setHint('Stopped');
  }, []);

  const clearRoute = useCallback(() => {
    pendingCrossFloorRef.current = null;
    stopWalk(true);
    setMapDest(null);
    setMapPath(null);
    setMapProgress(null);
  }, [stopWalk]);

  useEffect(() => { setMapFloor(floor); }, [floor]);

  const planCrossFloorLeg = useCallback((curWorld, curBlockers, fromPt, targetFloor, targetPt) => {
    const goUp = targetFloor > curWorld.floor;
    const stairs = curWorld.stairs || [];
    const stair = stairs.find((s) => (goUp ? s.dir === 'up' : s.dir === 'down'))
      || stairs.find((s) => Number.isFinite(s.to) && (goUp ? s.to > curWorld.floor : s.to < curWorld.floor))
      || stairs[0];
    if (!stair) return null;
    const goal = nearestWalkable(curWorld, curBlockers, { x: stair.x, z: stair.z }) || { x: stair.x, z: stair.z };
    const route = planPath(curWorld, curBlockers, fromPt, goal);
    return route && route.length ? { route, stair, goal } : null;
  }, []);

  const onMapPick = useCallback((pt, pickedFloor = world.floor) => {
    if (!pt) return;
    const pose = poseRef.current;
    const from = pose && pose.floor === world.floor ? { x: pose.x, z: pose.z } : { x: spawn.x, z: spawn.z };

    if (pickedFloor !== world.floor) {
      const targetWorld = worlds.get(pickedFloor);
      if (!targetWorld) return;
      const leg = planCrossFloorLeg(world, blockers, from, pickedFloor, pt);
      if (!leg) {
        showHint(`No stairs route from Floor ${world.floor} to Floor ${pickedFloor} yet`);
        return;
      }
      pendingCrossFloorRef.current = { floor: pickedFloor, x: pt.x, z: pt.z };
      stopWalk(true);
      setMapDest({ x: leg.goal.x, z: leg.goal.z, targetFloor: pickedFloor, targetX: pt.x, targetZ: pt.z });
      setMapPath(leg.route);
      setMapProgress(0);
      const len = leg.route.reduce((sum, p, i) => (
        sum + (i === 0 ? Math.hypot(p.x - from.x, p.z - from.z) : Math.hypot(p.x - leg.route[i - 1].x, p.z - leg.route[i - 1].z))
      ), 0);
      setMapLength(len);
      showHint(`Route via stairs → Floor ${pickedFloor} (${Math.round(len)} m to stairs)`);
      return;
    }

    pendingCrossFloorRef.current = null;
    // Snap the click to the nearest walkable spot so furniture/walls still get a
    // sensible destination instead of a dead pick.
    const goal = nearestWalkable(world, blockers, pt);
    if (!goal) {
      showHint('That spot is blocked — pick an open area');
      return;
    }
    const route = planPath(world, blockers, from, goal);
    if (!route || !route.length) {
      // Already standing there.
      showHint('You are already there');
      return;
    }
    stopWalk(true);
    setMapDest({ x: goal.x, z: goal.z });
    setMapPath(route);
    setMapProgress(0);
    const len = route.reduce((sum, p, i) => (
      sum + (i === 0 ? Math.hypot(p.x - from.x, p.z - from.z) : Math.hypot(p.x - route[i - 1].x, p.z - route[i - 1].z))
    ), 0);
    setMapLength(len);
  }, [world, worlds, blockers, poseRef, spawn, showHint, stopWalk, planCrossFloorLeg]);

  const startWalk = useCallback(() => {
    if (!mapPath || !mapPath.length) return;
    if (status.seated) queue('sit');
    const cmd = walkCmdRef.current;
    const pose = poseRef.current;
    const len = mapPath.reduce((sum, p, i) => (
      sum + (i === 0
        ? Math.hypot(p.x - (pose?.x ?? spawn.x), p.z - (pose?.z ?? spawn.z))
        : Math.hypot(p.x - mapPath[i - 1].x, p.z - mapPath[i - 1].z))
    ), 0);
    cmd.active = true;
    cmd.path = mapPath.map((p) => ({ x: p.x, z: p.z }));
    cmd.idx = 0;
    cmd.stuck = 0;
    cmd.progress = 0;
    cmd.total = Math.max(0.5, len);
    cmd.pose = null;
    setMapLength(len);
    setMapWalk(true);
    setMapOpen(false);
    inputRef.current.keys.clear();
    inputRef.current.joy = { x: 0, y: 0 };
    setHint(`Walking · ${Math.round(len)} m`);
  }, [mapPath, status.seated, queue, poseRef, spawn]);

  // Stream the live route into the maps while auto-walking: trim the walked
  // part so the drawn line always starts exactly at the character.
  useEffect(() => {
    if (!mapWalk) return undefined;
    let raf = 0;
    let last = 0;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (now - last < 90) return;
      last = now;
      const cmd = walkCmdRef.current;
      const p = cmd?.pose;
      if (!cmd?.active || !p) return;
      setMapProgress(cmd.progress || 0);
      setMapPath((prev) => {
        if (!prev || !prev.length) return prev;
        const rest = prev.slice(Math.min(cmd.idx, prev.length - 1));
        // Keep the remaining route live; the map draws a pen line from the
        // character to the first remaining waypoint itself.
        if (rest.length === prev.length) return prev;
        return rest;
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mapWalk]);

  const onArrive = useCallback((reason) => {
    walkCmdRef.current.active = false;
    walkCmdRef.current.pose = null;
    setMapWalk(false);
    setMapProgress(null);
    if (reason === 'done') {
      setMapPath(null);
      setMapDest(null);
      setHint('Arrived');
    } else if (reason === 'blocked') {
      setHint('Path blocked — pick another spot');
      setMapPath(null);
      setMapDest(null);
    } else if (reason === 'manual') {
      setMapDest(null);
      setMapPath(null);
    }
  }, []);

  /* ── Meeting dispatch: everyone walks to the meeting room ───────────── */

  const meetings = useMemo(() => {
    const out = [];
    if (meetSpots.board) out.push({ key: 'board', label: 'Meeting', roomName: meetSpots.board.room.name || 'Board room', spot: meetSpots.board });
    if (meetSpots.discussion) out.push({ key: 'discussion', label: 'Discussion', roomName: meetSpots.discussion.room.name || 'Discussion room', spot: meetSpots.discussion });
    if (meetSpots.gather) out.push({ key: 'gather', label: 'Gather', roomName: meetSpots.gather.room.name || 'Lounge', spot: meetSpots.gather });
    return out;
  }, [meetSpots]);

  const callMeeting = useCallback((key) => {
    const entry = meetings.find((m) => m.key === key);
    if (!entry) return;
    if (meetingKey === key) { setHint(`${entry.roomName} in progress`); return; }
    if (meetingKey) sim.endMeeting();
    const spot = entry.spot;
    const res = sim.dispatch({
      roomId: spot.room.id,
      chairIds: spot.chairIds,
      label: spot.label,
      standIds: [],
    });
    setMeetingKey(key);
    setMapOpen(false);
    setSwitchOpen(false);
    setControlsOpen(false);
    showHint(res.queued
      ? `${res.label} · ${res.queued} on the way to ${entry.roomName}`
      : `No free seats in ${entry.roomName}`);
  }, [meetings, meetingKey, sim, showHint]);

  const endMeeting = useCallback(() => {
    const n = sim.endMeeting();
    setMeetingKey(null);
    showHint(n ? `${n} returning to their desks` : 'Meeting ended');
  }, [sim, showHint]);

  const switchTo = useCallback((id) => {
    if (!id) return;
    if (id === activeId) {
      setSwitchOpen(false);
      return;
    }
    const pose = currentPose();
    const nextParked = { ...parked };
    if (validIds.has(activeId)) nextParked[activeId] = pose;
    const blockersMap = computeBlockersByFloor(worlds, layoutStore, shell);
    const target = startFor(id, { worlds, parked: nextParked, blockersByFloor: blockersMap, guide: true });
    setParked(nextParked);
    persistParkedStore(shell, nextParked);
    if (climbTimer.current) { window.clearTimeout(climbTimer.current); climbTimer.current = null; }
    inputRef.current.keys.clear();
    inputRef.current.joy = { x: 0, y: 0 };
    inputRef.current.look.dx = 0;
    inputRef.current.look.dy = 0;
    spawnKeyRef.current += 1;
    setActiveId(id);
    setFloor(target.floor);
    setSpawn({ key: spawnKeyRef.current, x: target.x, z: target.z, heading: target.heading });
    setStatus({ loc: '', seated: false, itemId: null });
    setSwitchOpen(false);
    setArrange(false);
    setSelectedId(null);
    setHover(null);
    setControlsOpen(false);
  }, [activeId, currentPose, parked, validIds, worlds, layoutStore, shell]);

  const exitPossession = useCallback(() => {
    const pose = currentPose();
    const nextParked = { ...parked };
    if (validIds.has(activeId)) nextParked[activeId] = pose;
    persistParkedStore(shell, nextParked);
    if (climbTimer.current) { window.clearTimeout(climbTimer.current); climbTimer.current = null; }
    inputRef.current.keys.clear();
    inputRef.current.joy = { x: 0, y: 0 };
    onExit?.({ floor: pose.floor, id: activeId });
  }, [currentPose, parked, validIds, activeId, shell, onExit]);

  const goToFloor = useCallback((n) => {
    if (n === floor) return;
    const w = worlds.get(n);
    if (!w) return;
    inputRef.current.keys.clear();
    inputRef.current.joy = { x: 0, y: 0 };
    spawnKeyRef.current += 1;
    setFloor(n);
    setSpawn({ key: spawnKeyRef.current, x: w.lift.x, z: w.lift.z, heading: w.lift.heading });
    setStatus((prev) => ({ ...prev, seated: false, itemId: null, loc: '' }));
    setSelectedId(null);
    setHover(null);
    setArrange(false);
    showHint(`Moved to floor ${n} lift`);
  }, [floor, worlds, showHint]);

  const returnGuideToGate = useCallback(() => {
    if (activeId !== 'guide') return;
    const gateWorld = worlds.get(1) || world;
    inputRef.current.keys.clear();
    inputRef.current.joy = { x: 0, y: 0 };
    spawnKeyRef.current += 1;
    setFloor(gateWorld.floor);
    setSpawn({ key: spawnKeyRef.current, x: gateWorld.gate.x, z: gateWorld.gate.z, heading: gateWorld.gate.heading });
    setStatus((prev) => ({ ...prev, seated: false, itemId: null, loc: '' }));
    setArrange(false);
    setSelectedId(null);
    showHint('Guide returned to the gate');
  }, [activeId, worlds, world, showHint]);

  const commitItem = useCallback((id, pose) => {
    setLayoutStore((prev) => {
      const curFloor = { ...(prev?.[shell]?.[String(floor)] || {}), [id]: pose };
      const next = { ...prev, [shell]: { ...(prev?.[shell] || {}), [String(floor)]: curFloor } };
      persistLayoutStore(next);
      return next;
    });
  }, [shell, floor]);

  const resetLayout = useCallback(() => {
    setLayoutStore((prev) => {
      const nextShell = { ...(prev?.[shell] || {}) };
      delete nextShell[String(floor)];
      const next = { ...prev, [shell]: nextShell };
      persistLayoutStore(next);
      return next;
    });
    setSelectedId(null);
    showHint('Layout reset to default');
  }, [shell, floor, showHint]);

  const climbTimer = useRef(null);
  const handleStairs = useCallback((zone) => {
    const to = zone?.to;
    if (!Number.isFinite(to) || to === floor || !worlds.has(to)) return;
    inputRef.current.keys.clear();
    inputRef.current.joy = { x: 0, y: 0 };
    setStatus((prev) => ({ ...prev, seated: false, itemId: null }));
    showHint(`Climbing stairs to Floor ${to}…`);
    if (climbTimer.current) window.clearTimeout(climbTimer.current);
    climbTimer.current = window.setTimeout(() => {
      climbTimer.current = null;
      const w = worlds.get(to);
      const back = (w.stairs || []).find((s) => s.to === floor);
      const spot = back?.arrive || { x: w.lift.x, z: w.lift.z };
      spawnKeyRef.current += 1;
      setFloor(to);
      setSpawn({ key: spawnKeyRef.current, x: spot.x, z: spot.z, heading: spot.heading ?? 0 });
      setStatus((prev) => ({ ...prev, seated: false, itemId: null, loc: '' }));
      setSelectedId(null);
      setHover(null);
      setArrange(false);
      setControlsOpen(false);
      // Continue cross-floor route automatically after climbing the stairs.
      const pending = pendingCrossFloorRef.current;
      if (pending) {
        const nextBlockers = blockersFor(w, applyOverrides(w.items, layoutStore?.[shell]?.[String(to)] || {}, w.bounds));
        if (to === pending.floor) {
          pendingCrossFloorRef.current = null;
          const goal = nearestWalkable(w, nextBlockers, { x: pending.x, z: pending.z });
          const route = goal ? planPath(w, nextBlockers, spot, goal) : null;
          if (route && route.length) {
            const len = route.reduce((sum, p, i) => (
              sum + (i === 0 ? Math.hypot(p.x - spot.x, p.z - spot.z) : Math.hypot(p.x - route[i - 1].x, p.z - route[i - 1].z))
            ), 0);
            const cmd = walkCmdRef.current;
            cmd.active = true;
            cmd.path = route.map((p) => ({ x: p.x, z: p.z }));
            cmd.idx = 0;
            cmd.stuck = 0;
            cmd.progress = 0;
            cmd.total = Math.max(0.5, len);
            cmd.pose = null;
            setMapDest({ x: goal.x, z: goal.z });
            setMapPath(route);
            setMapLength(len);
            setMapWalk(true);
            showHint(`Arrived Floor ${to} — walking to destination`);
          }
        } else {
          const leg = planCrossFloorLeg(w, nextBlockers, spot, pending.floor, pending);
          if (leg) {
            const cmd = walkCmdRef.current;
            cmd.active = true;
            cmd.path = leg.route.map((p) => ({ x: p.x, z: p.z }));
            cmd.idx = 0;
            cmd.stuck = 0;
            cmd.progress = 0;
            cmd.total = Math.max(0.5, 6);
            cmd.pose = null;
            setMapDest({ x: leg.goal.x, z: leg.goal.z, targetFloor: pending.floor });
            setMapPath(leg.route);
            setMapWalk(true);
            showHint(`Floor ${to} → continuing via stairs to Floor ${pending.floor}`);
          } else {
            pendingCrossFloorRef.current = null;
          }
        }
      }
    }, 620);
  }, [floor, worlds, showHint, layoutStore, shell, planCrossFloorLeg]);

  const handleSelfClick = useCallback(() => { setSwitchOpen(false); setControlsOpen(true); }, []);

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      const req = el.requestFullscreen?.();
      if (req?.catch) req.catch(() => showHint('Fullscreen is unavailable here'));
    } else {
      document.exitFullscreen?.().catch?.(() => {});
    }
  }, [showHint]);

  const mapOpenRef = useRef(false);
  mapOpenRef.current = mapOpen;
  const setMapOpenSafe = useCallback((v) => { setMapOpen(Boolean(v)); }, []);
  mapRef.current = setMapOpenSafe;

  actionsRef.current = {
    exit: exitPossession,
    toggleSwitch,
    toggleArrange,
    cycleCam,
    interact: () => queue('interact'),
    sit: () => queue('sit'),
  };

  /* ── Lifecycle effects ─────────────────────────────────────────────── */

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('fullscreenchange', onFs);
      if (hintTimer.current) clearTimeout(hintTimer.current);
      inputRef.current.keys.clear();
      inputRef.current.joy = { x: 0, y: 0 };
      if (climbTimer.current) { window.clearTimeout(climbTimer.current); climbTimer.current = null; }
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    const down = (e) => {
      if (modalRef.current) return;
      if (isTypingTarget(e.target)) return;
      const code = e.code;
      if (code === 'Escape') {
        e.preventDefault();
        if (mapOpenRef.current) { setMapOpenSafe(false); return; }
        actionsRef.current.exit();
        return;
      }
      if (code === 'Tab') {
        e.preventDefault();
        actionsRef.current.toggleSwitch();
        return;
      }
      if (code === 'KeyF') {
        e.preventDefault();
        if (!e.repeat) actionsRef.current.toggleArrange();
        return;
      }
      if (code === 'KeyM') {
        e.preventDefault();
        if (!e.repeat) setMapOpenSafe(!mapOpenRef.current);
        return;
      }
      if (code === 'KeyV') {
        e.preventDefault();
        if (!e.repeat) actionsRef.current.cycleCam();
        return;
      }
      if (code === 'KeyE') {
        e.preventDefault();
        if (!e.repeat) actionsRef.current.interact();
        return;
      }
      if (code === 'Space') {
        e.preventDefault();
        if (!e.repeat) actionsRef.current.sit();
        return;
      }
      if (MOVE_CODES.has(code)) {
        e.preventDefault();
        inputRef.current.keys.add(code);
      }
    };
    const up = (e) => inputRef.current.keys.delete(e.code);
    const blur = () => {
      inputRef.current.keys.clear();
      inputRef.current.joy = { x: 0, y: 0 };
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      blur();
    };
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    inputRef.current.keys.clear();
    inputRef.current.joy = { x: 0, y: 0 };
    inputRef.current.look.dx = 0;
    inputRef.current.look.dy = 0;
  }, [modalOpen]);

  // Drag-to-look on the 3D stage (mouse and touch).
  const lookDrag = useRef(null);
  useEffect(() => {
    const move = (e) => {
      const d = lookDrag.current;
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (dx || dy) {
        inputRef.current.look.dx += dx;
        inputRef.current.look.dy += dy;
        d.x = e.clientX;
        d.y = e.clientY;
      }
    };
    const up = (e) => {
      if (lookDrag.current && e.pointerId === lookDrag.current.id) lookDrag.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  const onStagePointerDown = (e) => {
    if (modalRef.current || arrange || switchOpen) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    lookDrag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  const selectedItem = selectedId ? items.find((it) => it.id === selectedId) : null;

  return (
    <div
      ref={rootRef}
      className={`possession-overlay${arrange ? ' is-arranging' : ''}${switchOpen ? ' is-switching' : ''}${fullscreen ? ' is-fullscreen' : ''}`}
      data-shell={shell}
      data-possessing={activeId}
    >
      <div className="possession-stage" onPointerDown={onStagePointerDown}>
        <div className="possession-veil" key={`veil-${world.floor}-${activeId}`} aria-hidden="true" />
        <PossessionScene
          shell={shell}
          floor={world.floor}
          world={world}
          items={items}
          blockers={blockers}
          agents={agents}
          activeChar={activeChar}
          spawn={spawn}
          inputRef={inputRef}
          poseRef={poseRef}
          camMode={camMode}
          arrange={arrange}
          selectedId={selectedId}
          parkedHere={parkedHere}
          parkedIds={parkedIds}
          guidePose={guidePose}
          reducedMotion={reducedMotion}
          switchMode={switchOpen}
          onPickCharacter={switchTo}
          onSelfClick={handleSelfClick}
          onCommitItem={commitItem}
          onSelectItem={setSelectedId}
          onStatus={handleStatus}
          onHint={showHint}
          onHover={setHover}
          occupiedChairs={occupiedChairs}
          onStairs={handleStairs}
          sim={sim}
          liveRef={liveRef}
          walkCmdRef={walkCmdRef}
          onArrive={onArrive}
          exterior={exterior}
        />
      </div>
      <PossessionHud
        activeChar={activeChar}
        status={status}
        floorNumbers={floorNumbers}
        floor={world.floor}
        camMode={camMode}
        arrange={arrange}
        selectedLabel={selectedItem?.label || null}
        controlsOpen={controlsOpen}
        toggleControls={toggleControls}
        switchOpen={switchOpen}
        toggleSwitch={toggleSwitch}
        closeSwitch={closeSwitch}
        switchQuery={switchQuery}
        setSwitchQuery={setSwitchQuery}
        characters={characters}
        hint={hint}
        hover={hover}
        fullscreen={fullscreen}
        inputRef={inputRef}
        onCycleCam={cycleCam}
        world={world}
        pois={minimapPois}
        poseRef={poseRef}
        liveRef={liveRef}
        ambientSeats={ambientSeats}
        reducedMotion={reducedMotion}
        onSit={() => queue('sit')}
        onInteract={() => queue('interact')}
        onToggleArrange={toggleArrange}
        onResetLayout={resetLayout}
        onSwitchTo={switchTo}
        onOpenAgent={(id) => onOpenAgent?.(id)}
        onReturnGuide={returnGuideToGate}
        onExit={exitPossession}
        onFloorChange={goToFloor}
        onToggleFullscreen={toggleFullscreen}
        agentIds={agentIds}
        mapOpen={mapOpen}
        setMapOpen={setMapOpen}
        mapFloor={mapFloor}
        setMapFloor={setMapFloor}
        worlds={worlds}
        mapDest={mapDest}
        mapPath={mapPath}
        mapWalk={mapWalk}
        mapProgress={mapProgress}
        mapLength={mapLength}
        onMapPick={onMapPick}
        onMapStart={startWalk}
        onMapStop={() => stopWalk(false)}
        meetings={meetings}
        meetingActive={meetingKey}
        onMeeting={callMeeting}
        onMeetingEnd={endMeeting}
        exterior={exterior}
        onToggleExterior={() => setExterior((v) => !v)}
      />
    </div>
  );
}
