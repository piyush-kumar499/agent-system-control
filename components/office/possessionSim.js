'use client';

/*
 * Independent behaviour for the ambient office population.
 *
 * Every character owns its pose, chair and animation state here. Nobody shares
 * a tile or a chair: seated people keep their own desk, and anyone who stands
 * up walks their own route before returning to their own chair. Meeting
 * dispatch temporarily replaces that routine with a scripted walk to a free
 * meeting chair (one chair per person), so several people sit at once.
 */
import { hashString } from './possessionActors';

const WALK = 1.15;
const ARRIVE = 0.18;
const MAX_WALKERS = 5;

function seed(agentId) {
  return hashString(`${agentId}:sim`) >>> 0;
}

/* Deterministic 0..1 stream per agent, so wander routes never coincide. */
function rng(agentId, salt) {
  let a = (seed(agentId) + Math.imul(salt + 1, 2654435761)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function standPoint(seat) {
  const r = seat?.rot ?? 0;
  return { x: seat.x + Math.sin(r) * 0.66, z: seat.z + Math.cos(r) * 0.66, heading: r };
}

function sitPose(seat) {
  return { x: seat.x, z: seat.z, heading: seat.rot ?? 0 };
}

function advance(pose, target, speed, dt) {
  const dx = target.x - pose.x;
  const dz = target.z - pose.z;
  const dist = Math.hypot(dx, dz);
  if (dist < ARRIVE) {
    pose.x = target.x;
    pose.z = target.z;
    return true;
  }
  const step = Math.min(dist, speed * dt);
  pose.x += (dx / dist) * step;
  pose.z += (dz / dist) * step;
  const want = Math.atan2(dx, dz);
  let dh = ((want - (pose.heading || 0) + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  pose.heading = (pose.heading || 0) + dh * (1 - Math.exp(-10 * dt));
  return false;
}

/* Clear walking rectangle for an area, cached per world. */
const laneCache = new WeakMap();
function areaLane(world, roomId) {
  let map = laneCache.get(world);
  if (!map) { map = new Map(); laneCache.set(world, map); }
  if (map.has(roomId)) return map.get(roomId);
  const room = (world.roomsInfo || []).find((r) => r.id === roomId);
  let lane = null;
  if (room) {
    if (world.openPlan && world.compact) {
      lane = room.id === 'open-social'
        ? { x0: room.x0 + 2.2, x1: room.x1 - 2.2, z0: -1.9, z1: 1.9 }
        : { x0: room.x0 + 2.4, x1: room.x1 - 2.4, z0: 6.0, z1: 7.1 };
    } else if (world.openPlan) {
      if (room.id === 'open-lounge') lane = { x0: room.x0 + 3.0, x1: room.x1 - 3.0, z0: 7.4, z1: 8.2 };
      else if (room.id === 'open-work') lane = { x0: room.x0 + 2.0, x1: room.x1 - 1.6, z0: 1.8, z1: 2.9 };
      else if (room.id === 'open-focus') lane = { x0: room.x0 + 1.6, x1: room.x1 - 2.0, z0: 1.8, z1: 2.9 };
    } else {
      lane = {
        x0: room.x0 + 0.9, x1: room.x1 - 0.9,
        z0: room.z0 + 0.9, z1: room.z1 - 0.9,
      };
    }
  }
  if (lane && (lane.x1 - lane.x0 < 1.4 || lane.z1 - lane.z0 < 0.5)) lane = null;
  map.set(roomId, lane);
  return lane;
}

/* Rooms where ambient people are allowed to stand up and stretch their legs. */
function wanderRoom(world, roomId) {
  if (world.openPlan) return Boolean(areaLane(world, roomId));
  return Boolean(areaLane(world, roomId));
}

export function createAgentSim({ world, agents, activeId, plan }) {
  const seats = (world.seats || []).filter((s) => s.agentId && s.agentId !== activeId);
  const chairKey = (s) => s.chairId || `${s.agentId}:seat`;
  const chairById = new Map(seats.map((s) => [chairKey(s), s]));
  const ownChair = new Map(seats.map((s) => [s.agentId, s]));

  // Meeting rooms (board room, discussion, lounge) usually have furniture but no
  // assigned agent seats. Promote their sittable props to real chairs so several
  // people can sit down side by side during a meeting.
  for (const item of world.items || []) {
    if (!item.sit) continue;
    const key = item.id;
    if (chairById.has(key)) continue;
    chairById.set(key, {
      agentId: null,
      x: item.x + (item.sit.sitOffset?.[0] || 0),
      z: item.z + (item.sit.sitOffset?.[1] || 0),
      rot: item.rot || 0,
      scale: item.scale || 1,
      chairId: key,
      deskId: item.id,
      roomId: item.roomId,
      roomName: item.roomName,
      prop: true,
    });
  }
  const agentById = new Map((agents || []).map((a) => [a.agentId, a]));
  const claim = new Map();   // chairKey -> agentId that reserved it
  const walkers = [];

  const state = new Map();
  for (const seat of seats) {
    const key = chairKey(seat);
    const st = {
      id: seat.agentId,
      agent: agentById.get(seat.agentId) || null,
      roomId: seat.roomId,
      chair: key,
      pose: sitPose(seat),
      mode: 'seated',
      queue: [],
      timer: 4 + (seed(seat.agentId) % 120) / 10,
      route: null,
      meeting: false,
      amp: 0,
    };
    state.set(st.id, st);
    claim.set(key, st.id);
  }

  const sim = {
    world,
    state,
    walkers,
    live: new Map(),
    meeting: null,
    meetingLabel: '',
    candidates: [...state.values()].filter((s) => s.agent),
    update: null,
    dispatch: null,
    endMeeting: null,
  };

  const laneTarget = (st, salt) => {
    const lane = areaLane(world, st.roomId);
    if (!lane) return null;
    const r = rng(st.id, salt);
    return {
      x: lane.x0 + (lane.x1 - lane.x0) * (0.1 + r() * 0.8),
      z: lane.z0 + (lane.z1 - lane.z0) * (0.15 + r() * 0.7),
    };
  };

  const routeBetween = (st, from, to) => {
    const planned = plan ? plan(from, to) : null;
    if (planned && planned.length) return planned;
    return [{ x: to.x, z: to.z }];
  };

  /* ── Ambient routine: stretch, walk a lane, come back ────────────────── */

  const beginStretch = (st, salt) => {
    const seat = chairById.get(st.chair);
    if (!seat) return false;
    const up = standPoint(seat);
    const target = laneTarget(st, salt);
    if (!target) return false;
    st.queue = routeBetween(st, up, target);
    st.mode = 'walk';
    st.route = 'stretch';
    st.pause = 0;
    return true;
  };

  const beginReturn = (st) => {
    const seat = chairById.get(st.chair);
    if (!seat) return false;
    const up = standPoint(seat);
    st.queue = routeBetween(st, st.pose, up);
    st.mode = 'walk';
    st.route = 'return';
    st.pause = 0;
    return true;
  };

  /* ── Meeting dispatch ────────────────────────────────────────────────── */

  sim.dispatch = ({ chairIds, roomId, roomIds, label, standIds }) => {
    // Switching rooms while a meeting runs is allowed: everyone re-routes from
    // wherever they are now (seat or floor) to the new room.
    const areas = new Set(roomIds?.length ? roomIds : (roomId ? [roomId] : []));
    const roomPool = [...chairById.values()].filter((s) => areas.has(s.roomId));
    let pool = (chairIds?.length ? chairIds.map((id) => chairById.get(id)).filter(Boolean) : [])
      .filter((seat) => areas.size === 0 || areas.has(seat.roomId));
    if (!pool.length) pool = roomPool;
    // Free chairs first, then chairs already held by someone moving with us.
    const moving = new Set([...state.values()].filter((s) => s.agent).map((s) => s.id));
    const free = pool.filter((seat) => {
      const owner = claim.get(chairKey(seat));
      return !owner || owner === seat.agentId || moving.has(owner);
    });
    const usable = free.length ? free : pool;
    const people = [...state.values()]
      .filter((s) => s.agent)
      .sort((a, b) => Number(a.meeting) - Number(b.meeting) || a.id.localeCompare(b.id));
    const seated = Math.min(usable.length, people.length);
    const picked = [];
    for (let i = 0; i < seated; i += 1) {
      const st = people[i];
      const seat = usable[i];
      const key = chairKey(seat);
      claim.set(key, st.id);
      st.meeting = true;
      st.mode = 'walk';
      st.route = 'meeting';
      st.meetChair = key;
      st.meetSeat = seat;
      // Re-route from the live pose so a room change mid-meeting walks, not teleports.
      st.queue = routeBetween(st, st.pose, seat);
      st.pause = 0;
      st.roomId = seat.roomId;
      st.chair = key;
      picked.push(st.id);
    }
    // A couple more people stand around the room's edge so it reads like a real
    // meeting. They are part of the meeting and return home with everyone else.
    const extras = people.slice(seated, seated + 2);
    for (const st of extras) {
      if (picked.includes(st.id)) continue;
      const around = roomEdgeSpot(world, areas, st.id);
      if (!around) continue;
      st.meeting = true;
      st.mode = 'walk';
      st.route = 'meeting-stand';
      st.meetChair = null;
      st.meetSeat = null;
      st.queue = routeBetween(st, st.pose, around);
      st.standAt = around;
      st.pause = 0;
      const area = (world.roomsInfo || []).find((r) => areas.has(r.id));
      if (area) st.roomId = area.id;
      picked.push(st.id);
    }
    sim.meeting = { roomIds: [...areas], label };
    sim.meetingLabel = label || 'Meeting';
    return { queued: picked.length, label: sim.meetingLabel };
  };

  sim.endMeeting = () => {
    if (!sim.meeting) return 0;
    let n = 0;
    for (const st of state.values()) {
      if (!st.meeting) continue;
      st.meeting = false;
      st.meetChair = null;
      st.meetSeat = null;
      st.standAt = null;
      const home = ownChair.get(st.id);
      if (!home) {
        // No desk of its own: settle where it is instead of walking nowhere.
        st.mode = 'seated';
        st.timer = 10;
        st.queue = [];
        st.route = null;
        n += 1;
        continue;
      }
      const key = chairKey(home);
      claim.set(key, st.id);
      st.roomId = home.roomId;
      st.chair = key;
      const up = standPoint(home);
      // Already standing at the right side of the desk? Sit straight down.
      if (Math.hypot(st.pose.x - up.x, st.pose.z - up.z) < 0.35) {
        st.pose = sitPose(home);
        st.mode = 'seated';
        st.timer = 12 + (seed(st.id) % 90) / 10;
        st.queue = [];
        st.route = null;
        st.amp = 0;
      } else {
        st.route = 'return';
        st.mode = 'walk';
        st.queue = routeBetween(st, st.pose, up);
        st.pause = 0;
      }
      n += 1;
    }
    sim.meeting = null;
    sim.meetingLabel = '';
    return n;
  };

  /* ── Frame update ────────────────────────────────────────────────────── */

  sim.update = (dt, reducedMotion) => {
    const step = Math.min(0.06, dt || 0.016);
    let walkingNow = 0;
    for (const st of state.values()) if (st.mode === 'walk') walkingNow += 1;

    for (const st of state.values()) {
      if (st.mode === 'walk') {
        const target = st.queue[0];
        if (!target) {
          if (st.route === 'return') {
            const seat = chairById.get(st.chair);
            if (seat) {
              st.pose = sitPose(seat);
              st.chair = chairKey(seat);
              st.roomId = seat.roomId;
            }
            st.mode = 'seated';
            st.timer = 12 + (seed(st.id) % 140) / 10;
            st.amp = 0;
          } else if (st.route === 'meeting') {
            if (st.meetSeat) {
              st.pose = sitPose(st.meetSeat);
              st.chair = chairKey(st.meetSeat);
              st.roomId = st.meetSeat.roomId;
              st.mode = 'seated';
              st.timer = 30;
            } else {
              st.mode = 'stand';
            }
            st.amp = 0;
          } else if (st.route === 'meeting-stand') {
            st.mode = 'stand';
            st.amp = 0;
          } else {
            st.mode = 'seated';
            st.timer = 9 + (seed(st.id) % 100) / 10;
            st.amp = 0;
          }
          st.route = st.meeting ? 'meeting' : null;
          continue;
        }
        const speed = reducedMotion ? 2.6 : WALK;
        const done = advance(st.pose, target, speed, step);
        st.amp = reducedMotion ? 0 : 1;
        if (done) {
          st.queue.shift();
          if (!st.queue.length) {
            if (st.route === 'stretch') {
              st.mode = 'pause';
              st.timer = 2.4 + (seed(st.id) % 30) / 10;
              st.amp = 0;
            }
          }
        }
        continue;
      }

      if (st.mode === 'stand') {
        st.amp = 0;
        if (!st.meeting) {
          st.standAt = null;
          beginReturn(st);
        }
        continue;
      }

      if (st.mode === 'pause') {
        st.amp = 0;
        st.timer -= step;
        if (st.timer <= 0) beginReturn(st);
        continue;
      }

      // Seated.
      st.amp = 0;
      st.timer -= step;
      if (st.timer > 0) continue;
      if (st.meeting) {
        st.timer = 20;
        continue;
      }
      if (walkingNow < MAX_WALKERS && wanderRoom(world, st.roomId) && beginStretch(st, Math.floor(st.timer))) {
        walkingNow += 1;
      } else {
        st.timer = 8 + (seed(st.id) % 90) / 10;
      }
    }

    for (const st of state.values()) {
      sim.live.set(st.id, {
        x: st.pose.x,
        z: st.pose.z,
        heading: st.pose.heading || 0,
        seated: st.mode === 'seated',
        amp: st.amp,
      });
    }
  };

  return sim;
}

function roomEdgeSpot(world, areas, id) {
  const room = (world.roomsInfo || []).find((r) => areas.has(r.id));
  if (!room) return null;
  const r = rng(id, 7);
  return {
    x: room.x0 + (room.x1 - room.x0) * (0.12 + r() * 0.76),
    z: room.z0 + (room.z1 - room.z0) * (0.62 + r() * 0.24),
  };
}

/* Meeting targets available on the current floor. */
export function meetingSpots(world) {
  const rooms = world.roomsInfo || [];
  const match = (...names) => rooms.filter((r) => names.some((n) => new RegExp(n, 'i').test(r.name || '')));
  const chairsIn = (roomId) => (world.seats || [])
    .filter((s) => s.roomId === roomId && s.chairId)
    .map((s) => s.chairId);
  const board = match('board', 'meeting')[0] || null;
  const discussion = match('discussion')[0] || null;
  const social = match('lounge', 'social')[0] || null;
  const open = rooms.find((r) => /open/i.test(r.name || '')) || null;
  const gatherRoom = social || open || match('gallery', 'reception', 'lobby', 'pantry')[0] || null;
  return {
    board: board ? { room: board, chairIds: chairsIn(board.id), label: 'Board meeting' } : null,
    discussion: discussion ? { room: discussion, chairIds: chairsIn(discussion.id), label: 'Discussion' } : null,
    gather: gatherRoom ? {
      room: gatherRoom,
      chairIds: chairsIn(gatherRoom.id),
      label: 'Gather',
    } : null,
  };
}
