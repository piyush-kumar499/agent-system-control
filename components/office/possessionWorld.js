/*
 * Walkable world, furniture and persistence helpers for possession mode.
 *
 * Everything here is deterministic and local to the browser: furniture
 * overrides and parked characters live in localStorage, never on the server.
 */
import OFFICE_LAYOUT from '../../public/office-assets/layout.json';

export const REAL_CENTER = OFFICE_LAYOUT.center || [15.5, 0, -11.6];
export const RW = 10.5;
export const RD = 7.2;
export const FLOOR_H = 4.2;
export const PROC_W = 3 * RW + 4 * 0.16;
export const PROC_D = 2 * RD + 2.6 + 3 * 0.16;
export const COMPACT_ROW_Z = RD / 2 + 1.3;
// Compact open-plan floors extend past the lift/stair landing into a glazed
// studio wing, so entering the floor faces the workspace instead of a wall.
export const COMPACT_FRONT_Z0 = RD + 4.4;
export const COMPACT_FRONT_Z1 = COMPACT_FRONT_Z0 + 0.16;
export const STORE_LAYOUT = 'agent_office_furniture_v1';
export const STORE_PARKED = 'agent_office_parked_v1';

const rad = (deg) => (deg * Math.PI) / 180;

const FP = {
  desk: [1.62, 0.8],
  chair: [0.64, 0.64],
  sofa: [2.05, 0.95],
  coffee_table: [1.12, 0.62],
  bookshelf: [1.18, 0.44],
  plant_large: [0.72, 0.72],
  plant_small: [0.46, 0.46],
  work_table: [2.2, 0.95],
  meeting_table: [3.4, 1.4],
  high_table: [1.5, 0.72],
  stool: [0.48, 0.48],
  desk_exec: [2.1, 0.95],
  reception_desk: [2.9, 0.9],
  directory_sign: [0.8, 0.2],
  wall_display: [1.7, 0.16],
  whiteboard: [1.9, 0.16],
  rack: [0.66, 0.96],
  crate: [1.0, 0.9],
  cabinet: [0.55, 1.5],
  pdesk: [1.62, 0.8],
  pchair: [0.64, 0.64],
  pmonitor: [0.52, 0.3],
  glass_panel: [2.2, 0.1],
  rug: [3.0, 2.0],
};

export const GLB_FOR_KIND = {
  desk: 'desk.glb',
  chair: 'chair.glb',
  sofa: 'sofa.glb',
  coffee_table: 'coffee_table.glb',
  bookshelf: 'bookshelf.glb',
  plant_large: 'plant_large.glb',
  plant_small: 'plant_small.glb',
  work_table: 'work_table.glb',
  meeting_table: 'meeting_table.glb',
  high_table: 'high_table.glb',
  stool: 'stool.glb',
  desk_exec: 'desk_exec.glb',
  reception_desk: 'reception_desk.glb',
  directory_sign: 'directory_sign.glb',
  wall_display: 'wall_display.glb',
  whiteboard: 'whiteboard.glb',
};

const LABELS = {
  desk: 'Desk',
  chair: 'Office chair',
  sofa: 'Sofa',
  coffee_table: 'Coffee table',
  bookshelf: 'Bookshelf',
  plant_large: 'Large plant',
  plant_small: 'Small plant',
  work_table: 'Work table',
  meeting_table: 'Meeting table',
  high_table: 'High table',
  stool: 'Stool',
  desk_exec: 'Executive desk',
  reception_desk: 'Reception desk',
  directory_sign: 'Directory sign',
  wall_display: 'Wall display',
  whiteboard: 'Whiteboard',
  rack: 'Server rack',
  crate: 'Storage crate',
  cabinet: 'Cabinet',
  pdesk: 'Desk',
  pchair: 'Office chair',
  pmonitor: 'Monitor',
  glass_panel: 'Glass partition',
  rug: 'Area rug',
};

const SITTABLE = new Set(['chair', 'sofa', 'stool', 'pchair']);

function makeItem(id, kind, x, z, extra = {}) {
  const scale = extra.scale ?? 1;
  const fp = FP[kind] || [0.7, 0.7];
  const label = extra.label || LABELS[kind] || kind;
  const sittable = SITTABLE.has(kind) && !extra.noSit;
  const item = {
    id,
    kind,
    label,
    x,
    z,
    rot: extra.rot || 0,
    scale,
    elev: extra.elev || 0,
    blocks: extra.blocks ?? !['wall_display', 'whiteboard', 'directory_sign', 'pmonitor', 'rug'].includes(kind),
    footprint: extra.footprint
      ? [extra.footprint[0], extra.footprint[1]]
      : [fp[0] * scale, fp[1] * scale],
    roomId: extra.roomId || null,
    roomName: extra.roomName || null,
    guideOnly: Boolean(extra.guideOnly),
    monitor: kind === 'monitor' || kind === 'pmonitor',
    sit: sittable
      ? {
        sitOffset: extra.sitOffset || [0, 0],
        standOffset: extra.standOffset || [0, -0.92 * scale],
      }
      : null,
    initial: { x, z, rot: extra.rot || 0 },
  };
  return item;
}

/* ── Real building shell ───────────────────────────────────────────────── */

// Wall segments extracted from public/office-assets/building/building-L1.glb
// (WALL-L1-*) in layout coordinates. Doorways are the gaps between segments.
const REAL_WALLS_RAW = [
  [-0.15, 13, -0.15, 0.15], [15, 32.15, -0.15, 0.15],
  [29.43, 30.45, -1.08, -0.93], [31.05, 32.07, -1.08, -0.93],
  [-0.07, 3.5, -8.07, -7.93], [4.5, 15.5, -8.07, -7.93],
  [18.5, 22.5, -8.07, -7.93], [23.5, 27.25, -8.07, -7.93],
  [28.25, 30.25, -8.07, -7.93], [31.25, 32.07, -8.07, -7.93],
  [-0.07, 2.5, -10.57, -10.43], [3.5, 9.5, -10.57, -10.43],
  [10.5, 17.2, -10.57, -10.43], [19.6, 22.5, -10.57, -10.43],
  [23.5, 28.5, -10.57, -10.43], [29.5, 32.07, -10.57, -10.43],
  [-0.07, 16.85, -16.58, -16.42], [17.85, 27.5, -16.58, -16.42],
  [28.5, 32.07, -16.58, -16.42],
  [-0.07, 3, -18.58, -18.42], [4, 10, -18.58, -18.42],
  [11, 16.5, -18.58, -18.42], [17.5, 22, -18.58, -18.42],
  [23, 30.5, -18.58, -18.42], [31.5, 32.07, -18.58, -18.42],
  [-0.15, 32.15, -24.15, -23.85],
  [31.85, 32.15, -8.65, -0.15], [31.85, 32.15, -23.85, -9.85],
  [-0.15, 0.15, -8.65, -0.15], [-0.15, 0.15, -16.9, -9.85], [-0.15, 0.15, -23.85, -18.1],
  [5.93, 6.07, -16.57, -10.43], [6.93, 7.07, -24.07, -18.43],
  [7.93, 8.07, -3.1, 0.07], [7.93, 8.07, -8.07, -4.9],
  [13.93, 14.07, -16.57, -10.43], [13.93, 14.07, -24.07, -18.43],
  [19.92, 20.08, -2.8, 0.07], [19.92, 20.08, -8.07, -5.2],
  [19.92, 20.08, -16.57, -10.43], [19.92, 20.08, -24.07, -18.43],
  [24.92, 25.08, -19.75, -18.43], [24.92, 25.08, -24.07, -20.75],
  [25.92, 26.08, -8.07, 0.07], [25.92, 26.08, -16.57, -10.43],
  [28.92, 29.08, -24.07, -18.43],
];

const REAL_ROOM_NAMES = new Map((OFFICE_LAYOUT.rooms || []).map((r) => [r.id, r.name]));
const REAL_ROOM_BOUNDS = new Map((OFFICE_LAYOUT.rooms || []).map((r) => [r.id, r.bounds]));
const TEAM_LAYOUT = new Map((OFFICE_LAYOUT.rooms || []).filter((r) => r.team).map((r) => [r.id, r]));

function addRealItem(items, id, kind, x, z, extra = {}) {
  items.push(makeItem(`r:${id}`, kind, x - REAL_CENTER[0], z - REAL_CENTER[2], extra));
}

function realRoomUsedSet(mapping) {
  return new Set((mapping?.mapped || []).map((m) => m.physical.id));
}

function addNook(items, room, lounge) {
  const { x0, x1, z0, z1 } = room.bounds;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const w = x1 - x0;
  const d = z1 - z0;
  const id = room.id;
  if (lounge) {
    addRealItem(items, `${id}:sofa`, 'sofa', cx, cz - 0.9, { rot: 0, roomId: id, roomName: room.name });
    addRealItem(items, `${id}:table`, 'coffee_table', cx, cz + 0.35, { rot: 0, roomId: id, roomName: room.name });
    addRealItem(items, `${id}:shelf`, 'bookshelf', cx - w / 2 + 0.5, cz - 0.2, { rot: Math.PI / 2, roomId: id, roomName: room.name });
    addRealItem(items, `${id}:plant`, 'plant_large', cx + w / 2 - 0.7, cz + d / 2 - 0.7, { scale: 0.9, roomId: id, roomName: room.name });
    addRealItem(items, `${id}:display`, 'wall_display', cx, z0 + 0.15, { elev: 1.1, roomId: id, roomName: room.name });
    return;
  }
  addRealItem(items, `${id}:table`, 'work_table', cx, cz - 0.2, { roomId: id, roomName: room.name });
  addRealItem(items, `${id}:chair-a`, 'chair', cx - 0.75, cz + 0.95, { rot: Math.PI, roomId: id, roomName: room.name });
  addRealItem(items, `${id}:chair-b`, 'chair', cx + 0.75, cz + 0.95, { rot: Math.PI, roomId: id, roomName: room.name });
  addRealItem(items, `${id}:shelf`, 'bookshelf', cx - w / 2 + 0.5, cz - 0.1, { rot: Math.PI / 2, roomId: id, roomName: room.name });
  addRealItem(items, `${id}:plant`, 'plant_large', cx + w / 2 - 0.7, cz - d / 2 + 0.75, { scale: 0.9, roomId: id, roomName: room.name });
  addRealItem(items, `${id}:board`, 'whiteboard', cx, z0 + 0.13, { elev: 0.55, roomId: id, roomName: room.name });
}

export function buildRealWorld(mapping, floorCount = 1) {
  const items = [];
  const walls = REAL_WALLS_RAW.map(([x0, x1, z0, z1]) => ({
    x0: x0 - REAL_CENTER[0],
    x1: x1 - REAL_CENTER[0],
    z0: z0 - REAL_CENTER[2],
    z1: z1 - REAL_CENTER[2],
    h: 3,
  }));
  const used = realRoomUsedSet(mapping);
  const partitions = [];
  const seats = [];

  // Lobby, always a shared space.
  addRealItem(items, 'lobby:reception', 'reception_desk', 14, -5.5, { roomId: 'L1-LOBBY', roomName: 'Reception' });
  addRealItem(items, 'lobby:sign', 'directory_sign', 11, -7.86, { elev: 0.75, roomId: 'L1-LOBBY', roomName: 'Reception' });
  addRealItem(items, 'lobby:sofa', 'sofa', 10.6, -2.2, { rot: 0.25, roomId: 'L1-LOBBY', roomName: 'Reception' });
  addRealItem(items, 'lobby:table', 'coffee_table', 10.6, -3.4, { roomId: 'L1-LOBBY', roomName: 'Reception' });
  addRealItem(items, 'lobby:plant-a', 'plant_large', 9.0, -7.1, { roomId: 'L1-LOBBY', roomName: 'Reception' });
  addRealItem(items, 'lobby:plant-b', 'plant_large', 19.1, -7.1, { roomId: 'L1-LOBBY', roomName: 'Reception' });
  addRealItem(items, 'lobby:plant-c', 'plant_small', 8.7, -0.8, { roomId: 'L1-LOBBY', roomName: 'Reception' });
  addRealItem(items, 'lobby:command-desk', 'desk_exec', 18.1, -5.4, { roomId: 'L1-LOBBY', roomName: 'Reception' });
  addRealItem(items, 'lobby:command-chair', 'chair', 18.1, -4.55, { rot: Math.PI, roomId: 'L1-LOBBY', roomName: 'Reception' });

  for (const m of mapping?.mapped || []) {
    const roomId = m.physical.id;
    const roomName = m.physical.name;
    for (let i = 0; i < m.seats.length; i += 1) {
      const seat = m.seats[i];
      const s = seat.scale ?? 1;
      const deskId = `r:${roomId}:desk-${i}`;
      const chairId = `r:${roomId}:chair-${i}`;
      const monitorId = `r:${roomId}:monitor-${i}`;
      items.push(makeItem(deskId, 'desk', seat.desk[0], seat.desk[1], { scale: s, roomId, roomName }));
      items.push(makeItem(chairId, 'chair', seat.seat[0], seat.seat[1], {
        rot: rad(seat.seat[2]), scale: s, roomId, roomName,
      }));
      items.push(makeItem(monitorId, 'pmonitor', seat.desk[0], seat.desk[1] - 0.12 * s, {
        scale: s, elev: 0.78 * s, roomId, roomName,
      }));
      seats.push({
        agentId: seat.agent.agentId,
        x: seat.seat[0],
        z: seat.seat[1],
        rot: rad(seat.seat[2]),
        scale: s,
        chairId,
        deskId,
        roomId,
        roomName,
      });
    }
    for (const p of m.partitions || []) {
      partitions.push({ x: p.x, z: p.z, w: p.w, d: p.d, h: p.h });
    }
  }

  // Unused team rooms become furnished studio nooks.
  for (const room of TEAM_LAYOUT.values()) {
    if (!used.has(room.id)) addNook(items, room, room.id === 'L1-BRUNO');
  }

  // Board room / discussion / director / gallery / lab when unused.
  if (!used.has('L1-MEET')) {
    addRealItem(items, 'meet:table', 'meeting_table', 4, -4, { roomId: 'L1-MEET', roomName: 'Board Room' });
    const meet = TEAM_LAYOUT.get('L1-MEET');
    (meet?.seats || []).forEach(([x, z, rot], i) => {
      addRealItem(items, `meet:chair-${i}`, 'chair', x, z, { rot: rad(rot), roomId: 'L1-MEET', roomName: 'Board Room' });
    });
    addRealItem(items, 'meet:display', 'wall_display', 4, -7.84, { elev: 1.15, roomId: 'L1-MEET', roomName: 'Board Room' });
    addRealItem(items, 'meet:plant-a', 'plant_large', 0.7, -0.7, { roomId: 'L1-MEET', roomName: 'Board Room' });
    addRealItem(items, 'meet:plant-b', 'plant_large', 7.3, -0.7, { roomId: 'L1-MEET', roomName: 'Board Room' });
  }
  if (!used.has('L1-DISC')) {
    addRealItem(items, 'disc:sofa-a', 'sofa', 1.1, -13.5, { rot: Math.PI / 2, roomId: 'L1-DISC', roomName: 'Discussion Room' });
    addRealItem(items, 'disc:sofa-b', 'sofa', 4.9, -13.5, { rot: -Math.PI / 2, roomId: 'L1-DISC', roomName: 'Discussion Room' });
    addRealItem(items, 'disc:table', 'coffee_table', 3, -13.5, { roomId: 'L1-DISC', roomName: 'Discussion Room' });
    addRealItem(items, 'disc:shelf', 'bookshelf', 3, -16.0, { roomId: 'L1-DISC', roomName: 'Discussion Room' });
    addRealItem(items, 'disc:plant', 'plant_large', 5.35, -15.9, { roomId: 'L1-DISC', roomName: 'Discussion Room' });
    addRealItem(items, 'disc:display', 'wall_display', 3, -10.6, { rot: Math.PI, elev: 1.15, roomId: 'L1-DISC', roomName: 'Discussion Room' });
  }
  if (!used.has('L1-CEO')) {
    addRealItem(items, 'ceo:desk', 'desk_exec', 3.5, -22.3, { roomId: 'L1-CEO', roomName: 'Director Suite' });
    addRealItem(items, 'ceo:chair', 'chair', 3.5, -21.45, { rot: Math.PI, roomId: 'L1-CEO', roomName: 'Director Suite' });
    addRealItem(items, 'ceo:shelf', 'bookshelf', 0.6, -20.2, { rot: Math.PI / 2, roomId: 'L1-CEO', roomName: 'Director Suite' });
    addRealItem(items, 'ceo:plant', 'plant_large', 6.3, -23.4, { roomId: 'L1-CEO', roomName: 'Director Suite' });
    addRealItem(items, 'ceo:display', 'wall_display', 3.5, -23.84, { elev: 1.2, roomId: 'L1-CEO', roomName: 'Director Suite' });
  }
  if (!used.has('L1-GALLERY')) {
    addRealItem(items, 'gallery:sofa', 'sofa', 23, -2.3, { rot: Math.PI, roomId: 'L1-GALLERY', roomName: 'Gallery' });
    addRealItem(items, 'gallery:table', 'coffee_table', 23, -3.6, { roomId: 'L1-GALLERY', roomName: 'Gallery' });
    addRealItem(items, 'gallery:shelf', 'bookshelf', 25.5, -5.6, { rot: -Math.PI / 2, roomId: 'L1-GALLERY', roomName: 'Gallery' });
    addRealItem(items, 'gallery:plant', 'plant_large', 20.6, -0.8, { roomId: 'L1-GALLERY', roomName: 'Gallery' });
    addRealItem(items, 'gallery:display', 'wall_display', 23, -0.16, { rot: Math.PI, elev: 1.15, roomId: 'L1-GALLERY', roomName: 'Gallery' });
  }
  if (!used.has('L1-LAB')) {
    addRealItem(items, 'lab:table-a', 'work_table', 29, -14.2, { roomId: 'L1-LAB', roomName: 'Innovation Lab' });
    addRealItem(items, 'lab:table-b', 'work_table', 29, -12.2, { roomId: 'L1-LAB', roomName: 'Innovation Lab' });
    addRealItem(items, 'lab:stool-a', 'stool', 27.6, -14.2, { roomId: 'L1-LAB', roomName: 'Innovation Lab' });
    addRealItem(items, 'lab:stool-b', 'stool', 30.4, -14.2, { roomId: 'L1-LAB', roomName: 'Innovation Lab' });
    addRealItem(items, 'lab:plant-a', 'plant_large', 31.2, -10.9, { roomId: 'L1-LAB', roomName: 'Innovation Lab' });
    addRealItem(items, 'lab:plant-b', 'plant_large', 26.8, -16.0, { roomId: 'L1-LAB', roomName: 'Innovation Lab' });
  }
  addRealItem(items, 'pantry:table', 'high_table', 27.8, -2.2, { roomId: 'L1-PANTRY', roomName: 'Pantry' });
  addRealItem(items, 'pantry:stool-a', 'stool', 27.8, -3.2, { roomId: 'L1-PANTRY', roomName: 'Pantry' });
  addRealItem(items, 'pantry:stool-b', 'stool', 27.8, -1.2, { roomId: 'L1-PANTRY', roomName: 'Pantry' });
  addRealItem(items, 'pantry:plant', 'plant_small', 26.6, -0.7, { roomId: 'L1-PANTRY', roomName: 'Pantry' });
  if (!used.has('L1-SERVER')) {
    [25.55, 26.3, 27.05, 27.8].forEach((x, i) => {
      addRealItem(items, `server:rack-${i}`, 'rack', x, -23.35, { roomId: 'L1-SERVER', roomName: 'Server Room' });
    });
    addRealItem(items, 'server:cabinet', 'cabinet', 29.35, -21.0, { roomId: 'L1-SERVER', roomName: 'Server Room' });
  }
  if (!used.has('L1-STORE')) {
    const crates = [
      [30.1, -23.2, 1.5, 1.05, 1.1], [30.35, -23.1, 1.05, 0.85, 1.0],
      [31.15, -22.9, 1.05, 0.9, 1.0], [30.1, -22.0, 1.25, 0.85, 1.0],
      [31.05, -21.9, 0.95, 0.7, 0.95],
    ];
    crates.forEach(([x, z, w, h, d], i) => {
      addRealItem(items, `store:crate-${i}`, 'crate', x, z, {
        roomId: 'L1-STORE', roomName: 'Storage', scale: w / FP.crate[0],
        footprint: [w, d],
      });
    });
  }
  addRealItem(items, 'corridor:plant-a', 'plant_large', 1.0, -17.5, { roomId: 'L1-CORR', roomName: 'Corridor' });
  addRealItem(items, 'corridor:plant-b', 'plant_large', 31.0, -17.5, { roomId: 'L1-NCORR', roomName: 'Corridor' });
  addRealItem(items, 'corridor:plant-c', 'plant_small', 21.0, -9.2, { roomId: 'L1-CORR', roomName: 'Corridor' });
  addRealItem(items, 'corridor:plant-d', 'plant_small', 11.0, -9.2, { roomId: 'L1-CORR', roomName: 'Corridor' });
  addRealItem(items, 'corridor:plant-e', 'plant_large', 15.2, -9.2, { roomId: 'L1-CORR', roomName: 'Corridor' });

  const doors = doorsFromWalls(walls);
  const interior = { x0: -15.5, x1: 16.5, z0: -12.4, z1: 11.6 };
  // The front entrance leads outside the building, so the follow-camera must
  // never slip out through it (the door lintel above would fill the view).
  for (const d of doors) {
    d.exterior = d.axis === 'x'
      ? (Math.abs(d.z - interior.z1) < 0.4 || Math.abs(d.z - interior.z0) < 0.4)
      : (Math.abs(d.x - interior.x0) < 0.4 || Math.abs(d.x - interior.x1) < 0.4);
  }
  // The GLB stair core runs along the left side of the core room (x -1.3..1.3,
  // z -4.7..-0.3) and is solid all the way down. The climb trigger is the clear
  // apron in front of the flight, and the landing sits in the lift lobby lane.
  // The solid body stops short of the trigger's front edge so the 0.3 m walk
  // radius can step onto the apron without grazing the collision box.
  const realUp = floorCount > 1
    ? stairZone('real-stairs-up', 'up', 2, 0, -0.125, 2.6, 0.75, 0, Math.PI / 2, 4.2, 0.62, 7)
    : null;
  if (realUp) {
    realUp.zone.arrive = { x: 1.85, z: 0, heading: Math.PI / 2 };
    realUp.zone.visual = null;
  }
  const stairs = realUp ? [realUp.zone] : [];
  const stairBlocks = realUp ? [realUp.block] : [];

  return {
    shell: 'real',
    floor: 1,
    baseY: 0,
    bounds: { x0: -25, x1: 26, z0: -18, z1: 22 },
    interior,
    perimeter: { x0: interior.x0, x1: interior.x1, z0: interior.z0, z1: interior.z1, h: 3 },
    walls,
    partitions,
    items,
    seats,
    doors,
    stairs,
    stairBlocks,
    roomsInfo: OFFICE_LAYOUT.rooms.map((r) => ({
      id: r.id,
      x0: r.bounds.x0 - REAL_CENTER[0], x1: r.bounds.x1 - REAL_CENTER[0],
      z0: r.bounds.z0 - REAL_CENTER[2], z1: r.bounds.z1 - REAL_CENTER[2], name: r.name,
    })),
    gate: { x: -1.5, z: 14.1, heading: Math.PI },
    lift: { x: 2.9, z: -1.6, heading: 0 },
    renderWalls: false,
    compact: false,
    width: 32,
    depth: 24,
  };
}

/* ── Procedural floors ─────────────────────────────────────────────────── */

export function procGridMetrics(roomCount = 6, compactCount = 0) {
  if (compactCount > 0) {
    const span = compactCount * RW + (compactCount - 1) * 0.16;
    return { cols: compactCount, rows: 1, w: span + 0.56, d: RD + 2.6 + 0.56, gapX: 0.16, rowGap: 2.6 };
  }
  const n = Math.max(1, roomCount || 1);
  if (n <= 6) {
    return { cols: 3, rows: 2, w: PROC_W, d: PROC_D, gapX: 0.16, rowGap: 2.6 };
  }
  const cols = 4;
  const rows = Math.ceil(n / cols);
  const gapX = 0.45;
  const rowGap = 2.4;
  const w = cols * RW + (cols + 1) * gapX;
  const d = rows * RD + (rows - 1) * rowGap + 0.9;
  return { cols, rows, w, d, gapX, rowGap };
}

function procSlot(index, compactCount, totalRooms = 6) {
  if (compactCount > 0) {
    const col = index % compactCount;
    const span = compactCount * RW + (compactCount - 1) * 0.16;
    const x0 = -span / 2 + col * (RW + 0.16);
    return { x0, x1: x0 + RW, z0: -RD / 2, z1: RD / 2, cx: x0 + RW / 2, cz: 0, row: 0, col };
  }
  const m = procGridMetrics(totalRooms, 0);
  const col = index % m.cols;
  const row = Math.floor(index / m.cols);
  if (totalRooms <= 6) {
    const x0 = -PROC_W / 2 + 0.16 + col * (RW + 0.16);
    const z0 = row === 0 ? PROC_D / 2 - 0.16 - RD : -PROC_D / 2 + 0.16;
    return { x0, x1: x0 + RW, z0, z1: z0 + RD, cx: x0 + RW / 2, cz: z0 + RD / 2, row, col };
  }
  const x0 = -m.w / 2 + m.gapX + col * (RW + m.gapX);
  const startZ = m.d / 2 - 0.45 - RD;
  const z0 = startZ - row * (RD + m.rowGap);
  return { x0, x1: x0 + RW, z0, z1: z0 + RD, cx: x0 + RW / 2, cz: z0 + RD / 2, row, col };
}

function deskGrid(x0, x1, z0, z1, n) {
  if (!n) return { seats: [], partitions: [], scale: 1 };
  const W = Math.max(0.6, x1 - x0);
  const D = Math.max(0.6, z1 - z0);
  let best = null;
  for (let cols = 1; cols <= n; cols += 1) {
    const rows = Math.ceil(n / cols);
    const px = W / cols;
    const pz = D / rows;
    const score = Math.min(px / 1.7, pz / 2.05);
    const balance = Math.abs(px - pz * 1.15);
    if (!best || score > best.score + 0.01 || (Math.abs(score - best.score) <= 0.01 && balance < best.balance)) {
      best = { cols, rows, px, pz, score, balance };
    }
  }
  const { cols, rows, px, pz, score } = best;
  const scale = Math.min(1.05, Math.max(0.58, score));
  const gx0 = (x0 + x1) / 2 - (cols * px) / 2;
  const gz0 = (z0 + z1) / 2 - (rows * pz) / 2;
  const seats = [];
  for (let i = 0; i < n; i += 1) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const x = gx0 + (c + 0.5) * px;
    const zc = gz0 + (r + 0.5) * pz;
    seats.push({ desk: [x, zc - 0.36 * scale], seat: [x, zc + 0.56 * scale, 180] });
  }
  const partitions = [];
  for (let r = 0; r < rows; r += 1) {
    const occupied = Math.min(cols, n - r * cols);
    if (occupied <= 0) continue;
    partitions.push({
      x: gx0 + (occupied * px) / 2,
      z: gz0 + r * pz + 0.02,
      w: Math.min(occupied * px - 0.14, occupied * 1.9 + 0.14),
      d: 0.05,
      h: 1.08,
    });
  }
  if (cols > 1) {
    const sideDepth = rows === 1 ? Math.min(pz - 0.35, 1.3) : rows * pz - 0.24;
    const sideZ = rows === 1 ? gz0 + pz / 2 - 0.12 : (z0 + z1) / 2;
    for (let c = 1; c < cols; c += 1) {
      partitions.push({ x: gx0 + c * px, z: sideZ, w: 0.05, d: sideDepth, h: 1.08 });
    }
  }
  return { seats, partitions, scale };
}

function wallBox(x0, x1, z0, z1, h = 2.8) {
  return { x0, x1, z0, z1, h };
}

/** Stair zone plus the solid stairwell body behind its trigger strip. */
function stairZone(id, dir, to, x, z, w, d, arriveZ, heading, depth = 1.0, labelZ = null, steps = null) {
  const front = z - d / 2;
  return {
    zone: {
      id, dir, to, x, z, w, d,
      arrive: { x, z: arriveZ, heading },
      visual: { x, z: front - depth / 2, w, depth, steps: steps || (depth > 0.6 ? 6 : 5) },
      labelZ: labelZ ?? front + 0.38,
    },
    block: { x0: x - w / 2, x1: x + w / 2, z0: front - depth, z1: front },
  };
}

/*
 * Stairs sit flush against the corridor wall, with a narrow trigger apron in
 * front of the steps and a clear walking lane left through the corridor.
 * Flights alternate ends of the corridor (A on 1→2, B on 2→3, …) and each
 * floor's down-flight is the exact reciprocal of the flight below it.
 */
function procStairs(floorNo, floorCount, compact) {
  const zones = [];
  const blocks = [];
  const push = (...args) => {
    const s = stairZone(...args);
    zones.push(s.zone);
    blocks.push(s.block);
  };
  const headingAlong = Math.PI / 2; // emerge facing along the corridor
  if (compact) {
    const corridorZ0 = RD / 2 + 0.16; // 3.76, inner face of the room front wall
    const w = 1.6;
    // The corridor is only 2 m deep on a compact floor, so the flights sit at
    // fixed x ±3.0 (reachable from the lift in the middle). The solid body hugs
    // the room-front wall (z 3.76..4.18); the trigger apron is z 4.18..4.90
    // (which includes the lift lane at z 4.51, as the upper-floor check walks
    // straight across from the lift), and the landing sits at z 5.18.
    const front = corridorZ0 + 0.42;
    const d = 0.72;
    const zC = front + d / 2;
    const arriveZ = corridorZ0 + 1.42;
    const flightX = (f) => (f % 2 === 1 ? -3.0 : 3.0);
    if (floorNo < floorCount) {
      push(`p:${floorNo}:stairs-up`, 'up', floorNo + 1, flightX(floorNo), zC, w, d, arriveZ, headingAlong, 0.42, 4.54, 5);
    }
    if (floorNo > 1) {
      push(`p:${floorNo}:stairs-down`, 'down', floorNo - 1, flightX(floorNo - 1), zC, w, d, arriveZ, headingAlong, 0.42, 4.54, 5);
    }
    return { zones, blocks };
  }
  const w = 1.6;
  // Flights alternate ends of the central corridor, clear of the lift.
  const flightX = (f) => (f % 2 === 1 ? -4.0 : 4.0);
  // Flight body hugs the -z corridor wall (z -1.38..-0.48); the trigger apron
  // (z -0.48..0.02) includes the walking centre line, while the lane beyond
  // z 0.02 stays clear.
  const front = -1.38 + 0.9;
  const zC = front + 0.25;
  const d = 0.5;
  const arriveZ = 0.45;
  if (floorNo < floorCount) {
    push(`p:${floorNo}:stairs-up`, 'up', floorNo + 1, flightX(floorNo), zC, w, d, arriveZ, headingAlong, 0.9, 0.28, 7);
  }
  if (floorNo > 1) {
    push(`p:${floorNo}:stairs-down`, 'down', floorNo - 1, flightX(floorNo - 1), zC, w, d, arriveZ, headingAlong, 0.9, 0.28, 7);
  }
  return { zones, blocks };
}

function doorSegmentsHorizontal(z0, z1, x0, x1, doorX, doorW) {
  const a = Math.max(x0, doorX - doorW / 2);
  const b = Math.min(x1, doorX + doorW / 2);
  const out = [];
  if (a > x0 + 0.02) out.push(wallBox(x0, a, z0, z1));
  if (x1 > b + 0.02) out.push(wallBox(b, x1, z0, z1));
  return out;
}

/* ── Open-plan upper floors ────────────────────────────────────────────────
 * Floor 2 and above are a single open workspace: no room cells, no room
 * doors and no interior partitions. Desks sit in pods, with a kitchen island,
 * lounge corners and glass meeting nooks around the edges. The lift, stairs
 * and entrance keep the exact same coordinates as the compartment layout so
 * movement, probes and saved poses stay valid.
 */

function openPlanZones(compact, halfW, halfD, compactSpan) {
  if (compact) {
    const half = compactSpan / 2;
    const split = RD / 2;
    // The rear half of the core (where Floor 1 has cells) and the glazed front
    // wing stay one continuous floor: two labelled areas, no room cells.
    return [
      { id: 'open-studio', name: 'Open studio', x0: -half, x1: half, z0: split, z1: COMPACT_FRONT_Z0 },
      { id: 'open-social', name: 'Lounge & social', x0: -half, x1: half, z0: -split, z1: split },
    ];
  }
  const corridorHalf = 1.38;
  return [
    { id: 'open-work', name: 'Open workspace', x0: -halfW, x1: 0, z0: -halfD, z1: -corridorHalf },
    { id: 'open-focus', name: 'Focus studio', x0: 0, x1: halfW, z0: -halfD, z1: -corridorHalf },
    { id: 'open-lounge', name: 'Lounge & collaboration', x0: -halfW, x1: halfW, z0: corridorHalf, z1: halfD },
  ];
}

function emitOpenPlanDesks(items, seats, floorNo, list, grid, roomId, roomName) {
  list.forEach((entry, i) => {
    const seat = grid.seats[i];
    if (!seat) return;
    const s = grid.scale;
    const key = entry.key;
    const deskId = `p:${floorNo}:open:desk-${key}`;
    const chairId = `p:${floorNo}:open:chair-${key}`;
    const monitorId = `p:${floorNo}:open:monitor-${key}`;
    items.push(makeItem(deskId, 'desk', seat.desk[0], seat.desk[1], { scale: s, roomId, roomName }));
    items.push(makeItem(chairId, 'chair', seat.seat[0], seat.seat[1], {
      rot: rad(seat.seat[2]), scale: s, roomId, roomName,
    }));
    items.push(makeItem(monitorId, 'pmonitor', seat.desk[0], seat.desk[1] - 0.12 * s, {
      scale: s, elev: 0.78 * s, roomId, roomName,
    }));
    seats.push({
      agentId: entry.agent.agentId,
      x: seat.seat[0],
      z: seat.seat[1],
      rot: rad(seat.seat[2]),
      scale: s,
      chairId,
      deskId,
      monitorId,
      roomId,
      roomName,
    });
  });
}

function addOpenPlanDesks(items, seats, floorNo, deskAgents, zones, compact, compactSpan) {
  if (!deskAgents.length) return;
  if (compact) {
    const half = compactSpan / 2;
    const zone = zones[0];
    // Front glazed wing: desk pods either side of a central aisle aligned with
    // the lift, leaving the stair landing and entry band clear.
    const x0 = -half + 1.2;
    const x1 = half - 1.2;
    const z0 = RD / 2 + 2.9;
    const z1 = Math.max(z0 + 1.4, COMPACT_FRONT_Z0 - 0.9);
    const split = x1 - x0 > 10 ? 2 : 1;
    const gap = split === 2 ? 2.0 : 0;
    const width = (x1 - x0 - gap * (split - 1)) / split;
    const groups = Array.from({ length: split }, () => []);
    // Deal round-robin so every pod gets a balanced mix of teams.
    deskAgents.forEach((entry, i) => groups[i % split].push(entry));
    groups.forEach((list, gi) => {
      if (!list.length) return;
      const gx0 = x0 + gi * (width + gap);
      const gx1 = gx0 + width;
      const grid = deskGrid(gx0, gx1, z0, z1, list.length);
      emitOpenPlanDesks(items, seats, floorNo, list, grid, zone.id, zone.name);
    });
    return;
  }
  const groups = zones.map(() => []);
  const perZone = Math.max(1, Math.ceil(deskAgents.length / zones.length));
  deskAgents.forEach((entry, i) => {
    const gi = Math.min(zones.length - 1, Math.floor(i / perZone));
    groups[gi].push(entry);
  });
  groups.forEach((list, gi) => {
    if (!list.length) return;
    const zone = zones[gi];
    const gx0 = zone.x0 + 0.9;
    const gx1 = zone.x1 - 0.9;
    const gz0 = zone.z0 + 0.8;
    const gz1 = zone.z1 - 0.8;
    const grid = deskGrid(gx0, gx1, gz0, gz1, list.length);
    emitOpenPlanDesks(items, seats, floorNo, list, grid, zone.id, zone.name);
  });
}

/* Glass meeting nook: a table with two chairs inside three glass panels.
 * rot 0 opens toward +z (glass back on -z); rot PI opens toward -z. */
function addOpenPlanPod(items, floorNo, key, x, z, rot = 0) {
  const roomName = 'Meeting pod';
  const add = (suffix, kind, px, pz, extra = {}) => {
    items.push(makeItem(`p:${floorNo}:open:${key}:${suffix}`, kind, px, pz, {
      roomId: null, roomName, ...extra,
    }));
  };
  const dir = rot === 0 ? 1 : -1;
  const back = z - 1.15 * dir;
  add('table', 'meeting_table', x, z);
  add('chair-a', 'chair', x, z - 0.95, { rot: 0 });
  add('chair-b', 'chair', x, z + 0.95, { rot: Math.PI });
  add('glass-back-a', 'glass_panel', x - 1.1, back);
  add('glass-back-b', 'glass_panel', x + 1.1, back);
  add('glass-side-a', 'glass_panel', x - 2.1, z, { rot: Math.PI / 2 });
  add('glass-side-b', 'glass_panel', x + 2.1, z, { rot: Math.PI / 2 });
}

function addOpenPlanLooseItems(items, floorNo, halfW, halfD, compact, compactSpan) {
  const add = (key, kind, x, z, extra = {}) => {
    items.push(makeItem(`p:${floorNo}:open:${key}`, kind, x, z, {
      roomId: null, roomName: 'Open workspace', ...extra,
    }));
  };
  if (compact) {
    const half = compactSpan / 2;
    const social = { roomId: 'open-social', roomName: 'Lounge & social' };
    // Rear social wing: kitchen island in the centre, glass meeting pods toward
    // the sides and lounge corners behind them on the widest plans.
    add('kitchen:island', 'high_table', 0, 0.8, social);
    add('kitchen:stool-a', 'stool', -1.15, 0.8, social);
    add('kitchen:stool-b', 'stool', 1.15, 0.8, social);
    const podX = half - 2.9;
    if (half >= 8.2) {
      addOpenPlanPod(items, floorNo, 'pod-left', -podX, 0.4, 0);
      addOpenPlanPod(items, floorNo, 'pod-right', podX, 0.4, 0);
    }
    if (half >= 13.0) {
      const lx = half - 2.9;
      add('lounge-left:rug', 'rug', -lx, -2.2);
      add('lounge-left:sofa', 'sofa', -lx, -2.55, { rot: 0 });
      add('lounge-left:table', 'coffee_table', -lx, -1.45);
      add('lounge-right:rug', 'rug', lx, -2.2);
      add('lounge-right:sofa', 'sofa', lx, -2.55, { rot: 0 });
      add('lounge-right:table', 'coffee_table', lx, -1.45);
    } else if (half < 8.2) {
      add('lounge:rug', 'rug', 0, -2.3);
      add('lounge:sofa', 'sofa', 0, -2.65, { rot: 0 });
      add('lounge:table', 'coffee_table', 0, -1.45);
    }
    add('plant-back-left', 'plant_large', -half + 0.85, 3.0, { scale: 0.95 });
    add('plant-back-right', 'plant_large', half - 0.85, 3.0, { scale: 0.95 });
    add('plant-entry-left', 'plant_small', -2.9, 6.3);
    add('plant-entry-right', 'plant_small', 2.9, 6.3);
    return;
  }
  // Non-compact upper floors with rooms: desks fill the two rear wings, so
  // the front zone becomes kitchen, glass nooks and lounge.
  add('kitchen:island', 'high_table', 0, 5.7);
  add('kitchen:stool-a', 'stool', -1.15, 5.7);
  add('kitchen:stool-b', 'stool', 1.15, 5.7);
  addOpenPlanPod(items, floorNo, 'pod-front-left', -7.2, 5.2, Math.PI);
  addOpenPlanPod(items, floorNo, 'pod-front-right', 7.2, 5.2, Math.PI);
  add('rug-front-a', 'rug', -12.6, 6.3);
  add('rug-front-b', 'rug', 12.6, 6.3);
  add('sofa-front-a', 'sofa', -12.6, 6.8, { rot: Math.PI });
  add('table-front-a', 'coffee_table', -12.6, 5.6);
  add('sofa-front-b', 'sofa', 12.6, 6.8, { rot: Math.PI });
  add('table-front-b', 'coffee_table', 12.6, 5.6);
  add('plant-front-a', 'plant_large', -halfW + 1.0, 8.0, { scale: 1.0 });
  add('plant-front-b', 'plant_large', halfW - 1.0, 8.0, { scale: 1.0 });
}

function buildOpenPlanWorld({
  rooms, floorNo, floorCount, compact, compactCount, baseY, halfW, halfD, compactSpan, stairs, stairBlocks,
}) {
  const items = [];
  const walls = [];
  const partitions = [];
  const seats = [];
  const doors = [];
  const zones = openPlanZones(compact, halfW, halfD, compactSpan);
  const roomsInfo = zones.map((z) => ({ ...z }));
  const deskAgents = rooms.flatMap((room, ri) => room.desks.map((agent, di) => ({
    agent, roomId: room.id, roomName: room.name, key: `${ri}-${di}`,
  })));

  if (compact) {
    const half = compactSpan / 2;
    const outer = half + 0.08;
    const corridorZ0 = RD / 2 + 0.16;
    const corridorZ1 = RD / 2 + 2.0;
    const frontZ0 = COMPACT_FRONT_Z0;
    const frontZ1 = COMPACT_FRONT_Z1;
    const glassify = (boxes) => boxes.map((b) => ({ ...b, glass: true }));
    walls.push(...glassify([wallBox(-outer - 0.08, outer + 0.08, -RD / 2 - 0.16, -RD / 2)]));
    walls.push(...glassify([wallBox(-outer - 0.16, -outer, -RD / 2 - 0.16, frontZ1)]));
    walls.push(...glassify([wallBox(outer, outer + 0.16, -RD / 2 - 0.16, frontZ1)]));
    walls.push(...glassify(doorSegmentsHorizontal(frontZ0, frontZ1, -outer, outer, 0, 2.8)));
    doors.push({ x: 0, z: frontZ0 + 0.08, w: 2.8, h: 2.25, axis: 'x', label: 'Main entrance', exterior: true });

    addOpenPlanDesks(items, seats, floorNo, deskAgents, zones, true, compactSpan);
    addOpenPlanLooseItems(items, floorNo, halfW, halfD, true, compactSpan);
    const slab = { x0: -outer - 0.24, x1: outer + 0.24, z0: -RD / 2 - 0.26, z1: frontZ1 + 0.5 };
    return {
      shell: 'proc',
      floor: floorNo,
      baseY,
      bounds: floorNo === 1
        ? { x0: -Math.max(16, half + 8), x1: Math.max(16, half + 8), z0: -11, z1: 13 }
        : { x0: -Math.max(6, half + 2), x1: Math.max(6, half + 2), z0: -RD / 2 - 0.8, z1: frontZ1 + 3.4 },
      interior: slab,
      perimeter: { x0: -outer - 0.08, x1: outer + 0.08, z0: -RD / 2 - 0.08, z1: frontZ0 + 0.08, h: 2.8 },
      walls,
      partitions,
      items,
      seats,
      doors,
      stairs,
      stairBlocks,
      roomsInfo,
      gate: { x: 0, z: frontZ1 + 1.6, heading: Math.PI },
      lift: { x: 0, z: corridorZ0 + 0.75, heading: 0 },
      renderWalls: true,
      compact: true,
      compactCount,
      width: slab.x1 - slab.x0,
      depth: slab.z1 - slab.z0,
      slab,
      corridor: { z0: corridorZ0, z1: corridorZ1 },
      openPlan: true,
    };
  }

  const corridorHalf = 1.38;
  const outerWalls = [
    ...doorSegmentsHorizontal(halfD - 0.16, halfD, -halfW, halfW, 0, 3.8),
    wallBox(-halfW, halfW, -halfD, -halfD + 0.16),
    wallBox(-halfW - 0.16, -halfW, -halfD, halfD),
    wallBox(halfW, halfW + 0.16, -halfD, halfD),
  ];
  for (const w of outerWalls) w.glass = true;
  walls.push(...outerWalls);
  doors.push({ x: 0, z: halfD - 0.08, w: 3.8, h: 2.3, axis: 'x', label: 'Main entrance', exterior: true });

  if (deskAgents.length) {
    // Desks go in the two rear wings; the front zone stays social.
    addOpenPlanDesks(items, seats, floorNo, deskAgents, zones.slice(0, 2), false);
    addOpenPlanLooseItems(items, floorNo, halfW, halfD, false, compactSpan);
  } else {
    addExpansionFloorItems(items, floorNo, halfW, halfD, corridorHalf);
  }
  const slab = { x0: -halfW - 0.3, x1: halfW + 0.3, z0: -halfD - 0.3, z1: halfD + 0.3 };
  return {
    shell: 'proc',
    floor: floorNo,
    baseY,
    bounds: floorNo === 1
      ? { x0: -21, x1: 21, z0: -14, z1: 15 }
      : { x0: -Math.max(8, halfW + 1), x1: Math.max(8, halfW + 1), z0: -halfD - 0.8, z1: halfD + 4.6 },
    interior: slab,
    perimeter: { x0: -halfW - 0.08, x1: halfW + 0.08, z0: -halfD + 0.08, z1: halfD - 0.08, h: 2.8 },
    walls,
    partitions,
    items,
    seats,
    doors,
    stairs,
    stairBlocks,
    roomsInfo,
    gate: { x: 0, z: halfD + 3.0, heading: Math.PI },
    lift: { x: 2.7, z: 0, heading: 0 },
    renderWalls: true,
    compact: false,
    compactCount: 0,
    width: slab.x1 - slab.x0,
    depth: slab.z1 - slab.z0,
    slab,
    corridor: { z0: -corridorHalf, z1: corridorHalf },
    openPlan: true,
  };
}

export function buildProcWorld(floorData, floorNo, floorCount = 1) {
  const rooms = floorData?.rooms || [];
  const compactCount = rooms.length > 0 && rooms.length <= 3 ? rooms.length : 0;
  const compact = compactCount > 0;
  const baseY = (Math.max(1, floorNo) - 1) * FLOOR_H;
  const gridM = procGridMetrics(rooms.length, compactCount);
  const halfW = compact ? PROC_W / 2 : gridM.w / 2;
  const halfD = compact ? PROC_D / 2 : gridM.d / 2;
  const compactSpan = compact ? compactCount * RW + (compactCount - 1) * 0.16 : 0;
  const { zones: stairs, blocks: stairBlocks } = procStairs(floorNo, floorCount, compact);
  // Only empty upper floors are open-plan studios; floors with assigned
  // department compartments render the real compartment grid in Walk mode too.
  if (floorNo >= 2 && rooms.length === 0) {
    return buildOpenPlanWorld({
      rooms, floorNo, floorCount, compact, compactCount, baseY, halfW, halfD, compactSpan, stairs, stairBlocks,
    });
  }
  const items = [];
  const walls = [];
  const partitions = [];
  const seats = [];
  const doors = [];

  const roomsInfo = rooms.map((r, i) => ({ ...procSlot(i, compactCount, rooms.length), id: r.id, name: r.name }));
  if (compact) {
    const span = compactSpan;
    const half = span / 2;
    const outer = half + 0.08;
    const corridorZ0 = RD / 2 + 0.16;
    const corridorZ1 = RD / 2 + 2.0;
    const frontZ0 = corridorZ1;
    const frontZ1 = corridorZ1 + 0.16;
    const glassify = (boxes) => boxes.map((b) => ({ ...b, glass: true }));
    // back + side walls (glazed), solid partition walls stay inside.
    walls.push(...glassify([wallBox(-outer - 0.08, outer + 0.08, -RD / 2 - 0.16, -RD / 2)]));
    walls.push(...glassify([wallBox(-outer - 0.16, -outer, -RD / 2 - 0.16, frontZ1)]));
    walls.push(...glassify([wallBox(outer, outer + 0.16, -RD / 2 - 0.16, frontZ1)]));
    // front wall with the entrance gap
    walls.push(...glassify(doorSegmentsHorizontal(frontZ0, frontZ1, -outer, outer, 0, 2.8)));
    doors.push({ x: 0, z: frontZ0 + 0.08, w: 2.8, h: 2.25, axis: 'x', label: 'Main entrance', exterior: true });
    // room front walls (to the entrance corridor), one door per room
    for (let i = 0; i < rooms.length; i += 1) {
      const slot = procSlot(i, compactCount);
      walls.push(...doorSegmentsHorizontal(RD / 2, RD / 2 + 0.16, slot.x0, slot.x1, slot.cx, 1.5));
      doors.push({ x: slot.cx, z: RD / 2 + 0.08, w: 1.5, h: 2.15, axis: 'x', label: rooms[i].name });
    }
    // partitions between rooms
    for (let i = 1; i < rooms.length; i += 1) {
      const x = -half + i * (RW + 0.16) - 0.08;
      walls.push(wallBox(x, x + 0.16, -RD / 2, RD / 2));
    }
    for (let i = 0; i < rooms.length; i += 1) {
      const room = rooms[i];
      const slot = procSlot(i, compactCount);
      addProcRoomFurniture(items, seats, partitions, room, slot, i, baseY, compact);
    }
    // corridor greenery at the far ends, clear of the lift and stair flights
    const plantX = Math.max(1.9, half - 1.0);
    items.push(makeItem(`p:${floorNo}:corridor:plant-a`, 'plant_small', -plantX, corridorZ0 + 0.55, { roomId: null, roomName: 'Entrance corridor' }));
    items.push(makeItem(`p:${floorNo}:corridor:plant-b`, 'plant_small', plantX, corridorZ0 + 0.55, { roomId: null, roomName: 'Entrance corridor' }));
    const slab = { x0: -outer - 0.24, x1: outer + 0.24, z0: -RD / 2 - 0.26, z1: frontZ1 + 0.5 };
    return {
      shell: 'proc',
      floor: floorNo,
      baseY,
      bounds: floorNo === 1
        ? { x0: -Math.max(16, half + 8), x1: Math.max(16, half + 8), z0: -11, z1: 13 }
        : { x0: -Math.max(6, half + 2), x1: Math.max(6, half + 2), z0: -RD / 2 - 0.8, z1: frontZ1 + 3.4 },
      interior: slab,
      perimeter: { x0: -outer - 0.08, x1: outer + 0.08, z0: -RD / 2 - 0.08, z1: frontZ0 + 0.08, h: 2.8 },
      walls,
      partitions,
      items,
      seats,
      doors,
      stairs,
      stairBlocks,
      roomsInfo,
      gate: { x: 0, z: frontZ1 + 1.6, heading: Math.PI },
      lift: { x: 0, z: corridorZ0 + 0.75, heading: 0 },
      renderWalls: true,
      compact: true,
      compactCount,
      width: slab.x1 - slab.x0,
      depth: slab.z1 - slab.z0,
      slab,
      corridor: { z0: corridorZ0, z1: corridorZ1 },
    };
  }

  const corridorHalf = 1.38;
  const expansion = rooms.length === 0;
  // Outer shell.
  const outerWalls = [
    ...doorSegmentsHorizontal(halfD - 0.16, halfD, -halfW, halfW, 0, 3.8),
    wallBox(-halfW, halfW, -halfD, -halfD + 0.16),
    wallBox(-halfW - 0.16, -halfW, -halfD, halfD),
    wallBox(halfW, halfW + 0.16, -halfD, halfD),
  ];
  if (expansion) for (const w of outerWalls) w.glass = true;
  walls.push(...outerWalls);
  doors.push({ x: 0, z: halfD - 0.08, w: 3.8, h: 2.3, axis: 'x', label: 'Main entrance', exterior: true });

  if (!expansion && rooms.length > 6) {
    // Multi-row (4×N) compartment layout (up to 16 compartments per floor):
    // each compartment gets clear glass side/end partitions and a doorway facing
    // its horizontal walking aisle. The central aisle sits cleanly at z = 0.
    for (let i = 0; i < rooms.length; i += 1) {
      const slot = procSlot(i, 0, rooms.length);
      const faceNorth = slot.cz > 0;
      const zDoor = faceNorth ? slot.z0 : slot.z1;
      const zBack = faceNorth ? slot.z1 : slot.z0;
      walls.push(...doorSegmentsHorizontal(zDoor - 0.07, zDoor + 0.07, slot.x0, slot.x1, slot.cx, 1.55));
      doors.push({ x: slot.cx, z: zDoor, w: 1.55, h: 2.15, axis: 'x', label: rooms[i].name });
      // Side glass dividers between compartments
      walls.push(wallBox(slot.x0 - 0.07, slot.x0 + 0.07, slot.z0, slot.z1));
      walls.push(wallBox(slot.x1 - 0.07, slot.x1 + 0.07, slot.z0, slot.z1));
      // Back divider wall
      if (Math.abs(zBack) < halfD - 0.5) {
        walls.push(wallBox(slot.x0, slot.x1, zBack - 0.07, zBack + 0.07));
      }
      addProcRoomFurniture(items, seats, partitions, rooms[i], slot, i, baseY, false);
    }
  } else {
    // Vertical partitions between the three columns (only when there are rooms).
    if (!expansion) {
      for (const side of [-1, 1]) {
        const x = side * (halfW - 0.16 - RW - 0.08);
        walls.push(wallBox(x, x + 0.16, corridorHalf, halfD));
        walls.push(wallBox(x, x + 0.16, -halfD, -corridorHalf));
      }
    }
    // Corridor-facing walls, with a door into every room.
    for (let i = 0; i < rooms.length; i += 1) {
      const slot = procSlot(i, 0, rooms.length);
      const zWall = slot.row === 0 ? corridorHalf : -corridorHalf;
      walls.push(...doorSegmentsHorizontal(zWall - 0.08, zWall + 0.08, slot.x0, slot.x1, slot.cx, 1.55));
      doors.push({ x: slot.cx, z: zWall, w: 1.55, h: 2.15, axis: 'x', label: rooms[i].name });
    }
    for (let i = 0; i < rooms.length; i += 1) {
      const room = rooms[i];
      const slot = procSlot(i, 0, rooms.length);
      addProcRoomFurniture(items, seats, partitions, room, slot, i, baseY, false);
    }
  }
  if (expansion) {
    addExpansionFloorItems(items, floorNo, halfW, halfD, corridorHalf);
  } else {
    // Corridor plants, away from the lift and stair flights.
    items.push(makeItem(`p:${floorNo}:corridor:plant-a`, 'plant_large', -halfW + 1.0, 0.95, { roomId: null, roomName: 'Central corridor' }));
    items.push(makeItem(`p:${floorNo}:corridor:plant-b`, 'plant_large', halfW - 1.0, -0.95, { roomId: null, roomName: 'Central corridor' }));
  }
  const slab = { x0: -halfW - 0.3, x1: halfW + 0.3, z0: -halfD - 0.3, z1: halfD + 0.3 };
  return {
    shell: 'proc',
    floor: floorNo,
    baseY,
    bounds: floorNo === 1
      ? { x0: -21, x1: 21, z0: -14, z1: 15 }
      : { x0: -Math.max(8, halfW + 1), x1: Math.max(8, halfW + 1), z0: -halfD - 0.8, z1: halfD + 4.6 },
    interior: slab,
    perimeter: { x0: -halfW - 0.08, x1: halfW + 0.08, z0: -halfD + 0.08, z1: halfD - 0.08, h: 2.8 },
    walls,
    partitions,
    items,
    seats,
    doors,
    stairs,
    stairBlocks,
    roomsInfo,
    gate: { x: 0, z: halfD + 3.0, heading: Math.PI },
    lift: { x: 2.7, z: 0, heading: 0 },
    renderWalls: true,
    compact: false,
    compactCount: 0,
    width: slab.x1 - slab.x0,
    depth: slab.z1 - slab.z0,
    slab,
    corridor: { z0: -corridorHalf, z1: corridorHalf },
  };
}

/** Furnish an empty expansion floor so upper storeys feel like real space. */
function addExpansionFloorItems(items, floorNo, halfW, halfD, corridorHalf) {
  const name = 'Open workspace';
  const add = (key, kind, x, z, extra = {}) => {
    items.push(makeItem(`p:${floorNo}:flex:${key}`, kind, x, z, { roomId: null, roomName: name, ...extra }));
  };
  // A clear centre lane runs from the entrance to the lift; clusters sit in
  // both open wings, well away from the corridor and stair flights.
  add('rear-lounge:sofa', 'sofa', -9.4, -5.6, { rot: 0 });
  add('rear-lounge:table', 'coffee_table', -9.4, -4.55);
  add('rear-lounge:shelf', 'bookshelf', -12.2, -5.4, { rot: Math.PI / 2 });
  add('rear-lounge:plant', 'plant_large', -7.1, -6.9, { scale: 0.95 });
  add('rear-studio:table', 'work_table', 9.4, -5.6);
  add('rear-studio:chair-a', 'chair', 8.55, -4.7, { rot: Math.PI });
  add('rear-studio:chair-b', 'chair', 10.25, -4.7, { rot: Math.PI });
  add('rear-studio:plant', 'plant_large', 12.3, -7.1, { scale: 0.9 });
  add('rear-studio:shelf', 'bookshelf', 12.2, -4.0, { rot: -Math.PI / 2 });
  add('rear-collab:table', 'high_table', 4.4, -5.8);
  add('rear-collab:stool-a', 'stool', 3.65, -5.8);
  add('rear-collab:stool-b', 'stool', 5.15, -5.8);

  add('front-studio:table', 'work_table', -9.2, 5.7);
  add('front-studio:chair-a', 'chair', -10.05, 4.8, { rot: 0 });
  add('front-studio:chair-b', 'chair', -8.35, 4.8, { rot: 0 });
  add('front-studio:plant', 'plant_large', -12.4, 7.1, { scale: 0.9 });
  add('front-lounge:sofa', 'sofa', 9.2, 5.8, { rot: Math.PI });
  add('front-lounge:table', 'coffee_table', 9.2, 4.75);
  add('front-lounge:shelf', 'bookshelf', 12.1, 5.6, { rot: -Math.PI / 2 });
  add('front-lounge:plant', 'plant_large', 7.0, 7.0, { scale: 0.95 });
  add('front-collab:table', 'high_table', -4.4, 5.8);
  add('front-collab:stool-a', 'stool', -5.15, 5.8);
  add('front-collab:stool-b', 'stool', -3.65, 5.8);

  add('plant-corner-a', 'plant_large', -halfW + 1.4, -halfD + 1.5, { scale: 1.05 });
  add('plant-corner-b', 'plant_large', halfW - 1.4, -halfD + 1.5, { scale: 1.05 });
  add('plant-corner-c', 'plant_large', -halfW + 1.4, halfD - 1.5, { scale: 1.05 });
  add('plant-corner-d', 'plant_large', halfW - 1.4, halfD - 1.5, { scale: 1.05 });
  const plantX = Math.min(halfW - 2.0, 6.5);
  add('plant-lane-a', 'plant_small', -plantX, corridorHalf + 0.55);
  add('plant-lane-b', 'plant_small', plantX, -corridorHalf - 0.55);

  // Mid-floor clusters give the open upper storey life near the entrance and
  // lift, while the centre lane (z = 0, x -halfW..halfW) stays completely
  // clear for walking and for the down-stair flight at x = -4.
  add('mid-studio:table', 'work_table', 7.3, 3.15);
  add('mid-studio:chair-a', 'chair', 6.45, 2.3, { rot: 0 });
  add('mid-studio:chair-b', 'chair', 8.15, 2.3, { rot: 0 });
  add('mid-studio:plant', 'plant_small', 5.4, 3.4);
  add('mid-collab:table', 'high_table', -6.9, 3.2);
  add('mid-collab:stool-a', 'stool', -7.65, 3.2);
  add('mid-collab:stool-b', 'stool', -6.15, 3.2);
  add('mid-lounge:bench', 'sofa', 7.1, -3.1, { rot: Math.PI });
  add('mid-lounge:table', 'coffee_table', 7.1, -4.0);
  add('mid-lounge:planter', 'plant_large', 9.0, -2.6, { scale: 0.9 });
  add('mid-rear:table', 'work_table', -6.4, -2.9);
  add('mid-rear:chair-a', 'chair', -7.25, -2.1, { rot: Math.PI });
  add('mid-rear:chair-b', 'chair', -5.55, -2.1, { rot: Math.PI });
  add('mid-rear:shelf', 'bookshelf', -3.9, -2.8, { rot: Math.PI });
}

function addProcRoomFurniture(items, seats, partitions, room, slot, index, baseY, compact) {
  const roomId = room.id;
  const roomName = room.name;
  const usable = {
    x0: slot.x0 + 0.62,
    x1: slot.x1 - 0.62,
    z0: slot.z0 + 0.72,
    z1: slot.z1 - 0.62,
  };
  const grid = deskGrid(usable.x0, usable.x1, usable.z0, usable.z1, room.desks.length);
  for (let i = 0; i < room.desks.length; i += 1) {
    const agent = room.desks[i];
    const seat = grid.seats[i];
    if (!seat) continue;
    const s = grid.scale;
    const deskId = `p:${index}:${roomId}:desk-${i}`;
    const chairId = `p:${index}:${roomId}:chair-${i}`;
    items.push(makeItem(deskId, 'pdesk', seat.desk[0], seat.desk[1], { scale: s, roomId, roomName }));
    items.push(makeItem(chairId, 'pchair', seat.seat[0], seat.seat[1], {
      rot: rad(seat.seat[2]), scale: s, roomId, roomName,
    }));
    items.push(makeItem(`p:${index}:${roomId}:monitor-${i}`, 'pmonitor', seat.desk[0], seat.desk[1] - 0.12 * s, {
      scale: s, elev: 0.76 * s, roomId, roomName,
    }));
    seats.push({
      agentId: agent.agentId,
      x: seat.seat[0],
      z: seat.seat[1],
      rot: rad(seat.seat[2]),
      scale: s,
      chairId,
      deskId,
      roomId,
      roomName,
    });
  }
  for (const p of grid.partitions) {
    partitions.push({ ...p, elev: baseY });
  }
  // Each room gets a little life: a board, a shelf and a plant, all movable.
  const farZ = slot.row === 0 ? slot.z1 - 0.18 : slot.z0 + 0.18;
  const face = slot.row === 0 ? Math.PI : 0;
  items.push(makeItem(`p:${index}:${roomId}:board`, 'whiteboard', slot.cx, farZ, {
    rot: face, elev: 0.55, roomId, roomName,
  }));
  const nearZ = slot.row === 0 ? slot.z1 - 0.58 : slot.z0 + 0.58;
  const wallSideX = slot.x0 + 0.34;
  items.push(makeItem(`p:${index}:${roomId}:shelf`, 'bookshelf', wallSideX, nearZ, {
    rot: slot.row === 0 ? -Math.PI / 2 : Math.PI / 2, scale: 0.82, roomId, roomName,
  }));
  items.push(makeItem(`p:${index}:${roomId}:plant`, 'plant_large', slot.x1 - 0.36, nearZ, {
    scale: 0.9, roomId, roomName,
  }));
}

/** Detect doorways as the gaps between collinear wall segments. */
export function doorsFromWalls(walls, base = null) {
  const doors = [];
  const groups = new Map();
  for (const w of walls) {
    const thinZ = w.z1 - w.z0 < 0.5 && w.x1 - w.x0 > 0.5;
    const thinX = w.x1 - w.x0 < 0.5 && w.z1 - w.z0 > 0.5;
    if (!thinZ && !thinX) continue;
    const axis = thinZ ? 'x' : 'z';
    const line = thinZ ? (w.z0 + w.z1) / 2 : (w.x0 + w.x1) / 2;
    const key = `${axis}:${Math.round(line * 10) / 10}`;
    if (!groups.has(key)) groups.set(key, { axis, line, segs: [], thickness: thinZ ? w.z1 - w.z0 : w.x1 - w.x0 });
    groups.get(key).segs.push(thinZ ? [w.x0, w.x1] : [w.z0, w.z1]);
  }
  for (const g of groups.values()) {
    const segs = g.segs.slice().sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < segs.length; i += 1) {
      const a = segs[i - 1][1];
      const b = segs[i][0];
      const gap = b - a;
      if (gap < 0.7 || gap > 5) continue;
      const center = (a + b) / 2;
      const door = g.axis === 'x'
        ? { x: center, z: g.line, w: gap, h: 2.2, axis: 'x', thickness: Math.max(0.2, g.thickness), label: 'Door' }
        : { x: g.line, z: center, w: gap, h: 2.2, axis: 'z', thickness: Math.max(0.2, g.thickness), label: 'Door' };
      if (base) {
        door.x -= base[0];
        door.z -= base[1];
      }
      doors.push(door);
    }
  }
  return doors;
}

export function doorBox(door, margin = 0.04) {
  const half = door.w / 2;
  const th = 0.09 + margin;
  return door.axis === 'x'
    ? { x0: door.x - half, x1: door.x + half, z0: door.z - th, z1: door.z + th }
    : { x0: door.x - th, x1: door.x + th, z0: door.z - half, z1: door.z + half };
}

export function buildWorlds({ shell, floors, mapping }) {
  const worlds = new Map();
  const floorCount = Math.max(1, ...(floors || []).map((f) => Number(f?.number) || 0));
  if (shell === 'real' && mapping) {
    worlds.set(1, buildRealWorld(mapping, floorCount));
    for (const f of floors || []) {
      if (Number(f.number) === 1) continue;
      worlds.set(Number(f.number), buildProcWorld(f, Number(f.number), floorCount));
    }
    return worlds;
  }
  for (const f of floors || []) {
    worlds.set(Number(f.number), buildProcWorld(f, Number(f.number), floorCount));
  }
  return worlds;
}

/* ── Runtime helpers ───────────────────────────────────────────────────── */

export function rotate2(x, z, rot) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [x * c + z * s, -x * s + z * c];
}

export function sitPoint(item) {
  const [ox, oz] = rotate2(item.sit?.sitOffset?.[0] || 0, item.sit?.sitOffset?.[1] || 0, item.rot);
  return { x: item.x + ox, z: item.z + oz, rot: item.rot };
}

export function standPoint(item) {
  const [ox, oz] = rotate2(item.sit?.standOffset?.[0] || 0, item.sit?.standOffset?.[1] || 0, item.rot);
  return { x: item.x + ox, z: item.z + oz, rot: item.rot };
}

export function itemBox(item) {
  const w = item.footprint?.[0] || 0.6;
  const d = item.footprint?.[1] || 0.6;
  const c = Math.abs(Math.cos(item.rot || 0));
  const s = Math.abs(Math.sin(item.rot || 0));
  const hx = (w * c + d * s) / 2;
  const hz = (w * s + d * c) / 2;
  return { x0: item.x - hx, x1: item.x + hx, z0: item.z - hz, z1: item.z + hz };
}

export function blockersFor(world, items) {
  const out = [];
  for (const w of world.walls) out.push(w);
  for (const b of world.stairBlocks || []) out.push(b);
  for (const p of world.partitions || []) {
    out.push({
      x0: p.x - p.w / 2,
      x1: p.x + p.w / 2,
      z0: p.z - p.d / 2,
      z1: p.z + p.d / 2,
    });
  }
  for (const item of items) {
    if (!item.blocks) continue;
    out.push({ ...itemBox(item), itemId: item.id });
  }
  return out;
}

export function circleHitsBox(x, z, r, b) {
  const cx = Math.max(b.x0, Math.min(x, b.x1));
  const cz = Math.max(b.z0, Math.min(z, b.z1));
  const dx = x - cx;
  const dz = z - cz;
  return dx * dx + dz * dz < r * r;
}

export function isFree(x, z, r, blockers, bounds) {
  if (x - r < bounds.x0 || x + r > bounds.x1 || z - r < bounds.z0 || z + r > bounds.z1) return false;
  for (const b of blockers) if (circleHitsBox(x, z, r, b)) return false;
  return true;
}

export function findFreeNear(x, z, r, blockers, bounds, tries = 12) {
  if (isFree(x, z, r, blockers, bounds)) return { x, z };
  const steps = [0.4, 0.7, 1.0, 1.3, 1.7, 2.1, 2.6];
  for (const dist of steps) {
    for (let i = 0; i < tries; i += 1) {
      const a = (i / tries) * Math.PI * 2;
      const nx = x + Math.cos(a) * dist;
      const nz = z + Math.sin(a) * dist;
      if (isFree(nx, nz, r, blockers, bounds)) return { x: nx, z: nz };
    }
  }
  return { x, z };
}

export function applyOverrides(items, overrides, bounds) {
  if (!overrides || !Object.keys(overrides).length) {
    return items.map((item) => ({ ...item, moved: false, rot: item.initial.rot }));
  }
  return items.map((item) => {
    const o = overrides[item.id];
    if (!o || !Number.isFinite(o.x) || !Number.isFinite(o.z)) {
      return { ...item, moved: false, rot: item.initial.rot };
    }
    const x = Math.min(bounds.x1 - 0.2, Math.max(bounds.x0 + 0.2, o.x));
    const z = Math.min(bounds.z1 - 0.2, Math.max(bounds.z0 + 0.2, o.z));
    const rot = Number.isFinite(o.rot) ? o.rot : item.initial.rot;
    return {
      ...item,
      x,
      z,
      rot,
      moved: Math.abs(x - item.initial.x) > 0.05 || Math.abs(z - item.initial.z) > 0.05,
    };
  });
}

export function locationFor(world, x, z) {
  if (world.shell === 'real') {
    const lx = x + REAL_CENTER[0];
    const lz = z + REAL_CENTER[2];
    for (const room of OFFICE_LAYOUT.rooms) {
      const b = room.bounds;
      if (lx >= b.x0 && lx <= b.x1 && lz >= b.z0 && lz <= b.z1) {
        if (room.id === 'L1-CORR' || room.id === 'L1-NCORR') return 'Corridor';
        return room.name;
      }
    }
    if (lx > -0.2 && lx < 32.2 && lz > -24.2 && lz < 0.2) return 'Hallway';
    return 'Grounds';
  }
  for (const room of world.roomsInfo || []) {
    if (x >= room.x0 && x <= room.x1 && z >= room.z0 && z <= room.z1) return room.name;
  }
  if (world.openPlan) {
    const s = world.slab;
    if (s && (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1)) return 'Grounds';
    return 'Open floor';
  }
  if (world.compact) {
    if (world.corridor && z >= world.corridor.z0 - 0.2 && z <= world.corridor.z1 + 0.2) return 'Entrance corridor';
    if (z < world.slab.z0 || z > world.slab.z1) return 'Grounds';
    return 'Entrance corridor';
  }
  if (z > -1.6 && z < 1.6) return 'Central corridor';
  if (z < world.slab.z0 || z > world.slab.z1) return 'Grounds';
  return 'Hallway';
}

export function standFor(item) {
  if (!item?.sit) return { x: item.x, z: item.z, rot: item.rot };
  const p = standPoint(item);
  return { x: p.x, z: p.z, rot: p.rot };
}

export function nearestSittable(items, x, z, blockedIds) {
  let best = null;
  for (const item of items) {
    if (!item.sit || blockedIds?.has(item.id)) continue;
    const p = sitPoint(item);
    const dist = Math.hypot(p.x - x, p.z - z);
    if (dist <= 1.85 && (!best || dist < best.dist)) best = { item, dist, ...p };
  }
  return best;
}

/*
 * Height-aware camera collision. Walls, partitions, stair bodies and door
 * lintels are solids; a doorway is a hole below its lintel, so the camera can
 * follow the character through it without ever cutting a wall corner.
 */
const cameraSolidCache = new WeakMap();

function cameraRigData(world) {
  if (cameraSolidCache.has(world)) return cameraSolidCache.get(world);
  const baseY = world.baseY || 0;
  const solids = [];
  let wallH = 2.8;
  for (const w of world.walls || []) {
    const h = w.h || 2.8;
    wallH = Math.max(wallH, h);
    solids.push({ x0: w.x0, x1: w.x1, z0: w.z0, z1: w.z1, y0: baseY, y1: baseY + h });
  }
  for (const p of world.partitions || []) {
    solids.push({
      x0: p.x - p.w / 2,
      x1: p.x + p.w / 2,
      z0: p.z - p.d / 2,
      z1: p.z + p.d / 2,
      y0: baseY,
      y1: baseY + (p.h || 1.1),
    });
  }
  for (const s of world.stairBlocks || []) {
    solids.push({ x0: s.x0, x1: s.x1, z0: s.z0, z1: s.z1, y0: baseY, y1: baseY + 2.45 });
  }
  for (const d of world.doors || []) {
    const b = doorBox(d, 0);
    const top = baseY + (d.h || 2.2);
    if (wallH > (d.h || 2.2) + 0.04) {
      solids.push({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, y0: top, y1: baseY + wallH });
    }
  }
  const env = world.perimeter || world.interior || null;
  const data = {
    solids,
    env: env ? { x0: env.x0, x1: env.x1, z0: env.z0, z1: env.z1 } : null,
    minY: baseY + 0.42,
    maxY: baseY + wallH - 0.3,
  };
  cameraSolidCache.set(world, data);
  return data;
}

export function cameraSolids(world) {
  return cameraRigData(world).solids;
}

/** First hit fraction of a segment against a box expanded by `r` in x/z and `pad` in y. */
function segmentBoxT(px, py, pz, dx, dy, dz, s, r, pad) {
  const lo = [s.x0 - r, s.y0 - pad, s.z0 - r];
  const hi = [s.x1 + r, s.y1 + pad, s.z1 + r];
  const p = [px, py, pz];
  const d = [dx, dy, dz];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 3; i += 1) {
    if (Math.abs(d[i]) < 1e-8) {
      if (p[i] < lo[i] || p[i] > hi[i]) return 1;
    } else {
      let a = (lo[i] - p[i]) / d[i];
      let b = (hi[i] - p[i]) / d[i];
      if (a > b) { const tmp = a; a = b; b = tmp; }
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t0 > t1) return 1;
    }
  }
  return t0;
}

/**
 * Sweep the camera arm from the character focus point to the desired camera
 * position. Stops at the first wall, partition, stair body, lintel or closed
 * exterior doorway. Returns the furthest safe point on the segment.
 */
export function cameraSafe(world, target, desired, radius = 0.2) {
  const { solids, env, minY, maxY } = cameraRigData(world);
  const pad = 0.08;
  const tx = target.x;
  const ty = Math.min(maxY, Math.max(minY, target.y ?? minY + 1));
  const tz = target.z;
  const dy = Math.min(maxY, Math.max(minY, desired.y ?? ty)) - ty;
  const dx = desired.x - tx;
  const dz = desired.z - tz;
  let safe = 1;
  for (const s of solids) {
    const t = segmentBoxT(tx, ty, tz, dx, dy, dz, s, radius, pad);
    if (t < safe) safe = t;
  }
  // Never trust the damped position blindly: re-sweep from the character.
  const back = safe >= 1 ? 1 : Math.max(0, safe - 0.02);
  let x = tx + dx * back;
  let y = ty + dy * back;
  let z = tz + dz * back;
  // While the character is indoors the camera must stay inside the floor
  // envelope, even when the desired orbit sits past an open exterior door.
  if (env && tx > env.x0 && tx < env.x1 && tz > env.z0 && tz < env.z1) {
    const m = radius + 0.02;
    x = Math.min(env.x1 - m, Math.max(env.x0 + m, x));
    z = Math.min(env.z1 - m, Math.max(env.z0 + m, z));
  }
  return { x, y, z };
}

export function parseJSON(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function loadLayoutStore() {
  if (typeof window === 'undefined') return {};
  const raw = parseJSON(window.localStorage.getItem(STORE_LAYOUT), {});
  return raw && typeof raw === 'object' ? raw : {};
}

export function persistLayoutStore(store) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORE_LAYOUT, JSON.stringify(store));
  } catch {
    /* storage may be disabled; the session still works in memory */
  }
}

export function loadParkedStore(shell, validIds) {
  if (typeof window === 'undefined') return {};
  const all = parseJSON(window.localStorage.getItem(STORE_PARKED), {});
  const raw = all && typeof all === 'object' ? all[shell] : null;
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  for (const [id, p] of Object.entries(raw)) {
    if (validIds && !validIds.has(id)) continue;
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.floor)) continue;
    out[id] = {
      floor: p.floor,
      x: p.x,
      z: p.z,
      heading: Number.isFinite(p.heading) ? p.heading : 0,
    };
  }
  return out;
}

export function persistParkedStore(shell, parked) {
  if (typeof window === 'undefined') return;
  const all = parseJSON(window.localStorage.getItem(STORE_PARKED), {});
  const next = all && typeof all === 'object' ? all : {};
  next[shell] = parked;
  try {
    window.localStorage.setItem(STORE_PARKED, JSON.stringify(next));
  } catch {
    /* ignore quota / privacy-mode failures */
  }
}

export function validateParked(p, worlds, blockersByFloor, id) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  const world = worlds.get(p.floor);
  if (!world) return null;
  const b = world.bounds;
  if (p.x < b.x0 + 0.2 || p.x > b.x1 - 0.2 || p.z < b.z0 + 0.2 || p.z > b.z1 - 0.2) return null;
  const blockers = blockersByFloor?.get(p.floor);
  if (blockers && !isFree(p.x, p.z, 0.3, blockers, b)) {
    const near = findFreeNear(p.x, p.z, 0.3, blockers, b);
    if (!isFree(near.x, near.z, 0.3, blockers, b)) return null;
    return { ...p, x: near.x, z: near.z, id };
  }
  return p;
}

/** Pick the nearest heading to `preferred` that leaves room behind for the camera. */
export function bestFacing(world, x, z, preferred = 0, want = 3.3) {
  const b = world.bounds;
  const clearance = (yaw) => {
    let d = 0;
    for (; d < want; d += 0.24) {
      const step = d + 0.24;
      const px = x - Math.sin(yaw) * step;
      const pz = z - Math.cos(yaw) * step;
      if (px < b.x0 || px > b.x1 || pz < b.z0 || pz > b.z1) break;
      let hit = false;
      for (const w of world.walls) {
        if (px > w.x0 - 0.14 && px < w.x1 + 0.14 && pz > w.z0 - 0.14 && pz < w.z1 + 0.14) { hit = true; break; }
      }
      if (hit) break;
    }
    return d;
  };
  let best = null;
  const tries = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.8, -1.8, 2.25, -2.25, 2.7, -2.7, Math.PI];
  for (const off of tries) {
    const yaw = preferred + off;
    const c = clearance(yaw);
    const score = Math.min(c, want) - Math.abs(off) * 0.35;
    if (!best || score > best.score + 0.001) best = { yaw, score };
    if (off === 0 && c >= want) break;
  }
  return best?.yaw ?? preferred;
}

export function startFor(id, { worlds, parked, blockersByFloor, guide }) {
  if (id === 'guide') {
    const p = validateParked(parked[id], worlds, blockersByFloor, id);
    if (p) return p;
    const world = worlds.get(1);
    return { floor: 1, x: world.gate.x, z: world.gate.z, heading: world.gate.heading };
  }
  const p = validateParked(parked[id], worlds, blockersByFloor, id);
  if (p) return p;
  for (const world of worlds.values()) {
    const seat = world.seats.find((s) => s.agentId === id);
    if (seat) {
      const blockers = blockersByFloor?.get(world.floor) || [];
      const near = findFreeNear(seat.x, seat.z + 0.9, 0.3, blockers, world.bounds);
      const baseHeading = (seat.rot ?? Math.PI) + Math.PI;
      return {
        floor: world.floor,
        x: near.x,
        z: near.z,
        heading: bestFacing(world, near.x, near.z, baseHeading),
      };
    }
  }
  const world = worlds.get(1) || [...worlds.values()][0];
  if (!world) return { floor: 1, x: 0, z: 0, heading: 0 };
  return { floor: world.floor, x: world.lift.x, z: world.lift.z, heading: world.lift.heading };
}
