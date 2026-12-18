'use client';

/*
 * Same-floor navigation for the possession map: a coarse occupancy grid plus
 * A* and line-of-sight smoothing, so a clicked destination turns into a path
 * the character can actually walk without clipping furniture or walls.
 */
import { circleHitsBox } from './possessionWorld';

const CELL = 0.45;
const RADIUS = 0.3;
const cache = new WeakMap();

function buildGrid(world, blockers) {
  const b = world.bounds || { x0: -20, x1: 20, z0: -20, z1: 20 };
  const w = Math.max(2, Math.ceil((b.x1 - b.x0) / CELL));
  const h = Math.max(2, Math.ceil((b.z1 - b.z0) / CELL));
  const free = new Uint8Array(w * h);
  for (let j = 0; j < h; j += 1) {
    const z = b.z0 + (j + 0.5) * CELL;
    for (let i = 0; i < w; i += 1) {
      const x = b.x0 + (i + 0.5) * CELL;
      free[j * w + i] = inside(x, z, blockers, b) ? 1 : 0;
    }
  }
  return { x0: b.x0, z0: b.z0, w, h, free, blockers };
}

function inside(x, z, blockers, bounds) {
  if (x - RADIUS < bounds.x0 || x + RADIUS > bounds.x1 || z - RADIUS < bounds.z0 || z + RADIUS > bounds.z1) {
    return false;
  }
  for (let i = 0; i < blockers.length; i += 1) {
    if (circleHitsBox(x, z, RADIUS, blockers[i])) return false;
  }
  return true;
}

function gridFor(world, blockers) {
  const hit = cache.get(world);
  if (hit && hit.blockers === blockers) return hit.grid;
  const grid = buildGrid(world, blockers);
  cache.set(world, { blockers, grid });
  return grid;
}

function cellOf(grid, x, z) {
  return {
    i: Math.max(0, Math.min(grid.w - 1, Math.floor((x - grid.x0) / CELL))),
    j: Math.max(0, Math.min(grid.h - 1, Math.floor((z - grid.z0) / CELL))),
  };
}

function centerOf(grid, i, j) {
  return { x: grid.x0 + (i + 0.5) * CELL, z: grid.z0 + (j + 0.5) * CELL };
}

function nearestFree(grid, i, j, maxRing = 6) {
  if (grid.free[j * grid.w + i]) return { i, j };
  for (let ring = 1; ring <= maxRing; ring += 1) {
    for (let dj = -ring; dj <= ring; dj += 1) {
      for (let di = -ring; di <= ring; di += 1) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= grid.w || nj >= grid.h) continue;
        if (grid.free[nj * grid.w + ni]) return { i: ni, j: nj };
      }
    }
  }
  return null;
}

/* Min-heap on the A* f-score. */
function heapPush(heap, node) {
  heap.push(node);
  let k = heap.length - 1;
  while (k > 0) {
    const p = (k - 1) >> 1;
    if (heap[p].f <= heap[k].f) break;
    [heap[p], heap[k]] = [heap[k], heap[p]];
    k = p;
  }
}

function heapPop(heap) {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length && last) {
    heap[0] = last;
    let k = 0;
    for (;;) {
      const l = k * 2 + 1;
      const r = l + 1;
      let m = k;
      if (l < heap.length && heap[l].f < heap[m].f) m = l;
      if (r < heap.length && heap[r].f < heap[m].f) m = r;
      if (m === k) break;
      [heap[m], heap[k]] = [heap[k], heap[m]];
      k = m;
    }
  }
  return top;
}

function smooth(grid, points) {
  if (points.length < 3) return points;
  const out = [points[0]];
  let anchor = 0;
  while (anchor < points.length - 1) {
    let best = anchor + 1;
    for (let k = points.length - 1; k > anchor + 1; k -= 1) {
      if (clearLine(grid, points[anchor], points[k])) { best = k; break; }
    }
    out.push(points[best]);
    anchor = best;
  }
  return out;
}

function clearLine(grid, a, b) {
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(dist / 0.16));
  for (let s = 1; s < steps; s += 1) {
    const t = s / steps;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const { i, j } = cellOf(grid, x, z);
    if (!grid.free[j * grid.w + i]) return false;
  }
  return true;
}

/* Nearest walkable point to an arbitrary spot (for a click on furniture). */
export function nearestWalkable(world, blockers, pt) {
  if (!world || !blockers || !pt) return null;
  const b = world.bounds || { x0: -20, x1: 20, z0: -20, z1: 20 };
  if (inside(pt.x, pt.z, blockers, b)) return { x: pt.x, z: pt.z };
  const grid = gridFor(world, blockers);
  const cell = nearestFree(grid, cellOf(grid, pt.x, pt.z).i, cellOf(grid, pt.x, pt.z).j);
  if (!cell) return null;
  const c = centerOf(grid, cell.i, cell.j);
  // Refine: walk out from the cell centre toward the click as far as it stays free.
  const dist = Math.hypot(pt.x - c.x, pt.z - c.z);
  if (dist < 0.01) return c;
  const steps = Math.max(1, Math.ceil(dist / 0.08));
  let best = c;
  for (let s = 1; s <= steps; s += 1) {
    const t = s / steps;
    const x = c.x + (pt.x - c.x) * t;
    const z = c.z + (pt.z - c.z) * t;
    if (!inside(x, z, blockers, b)) break;
    best = { x, z };
  }
  return best;
}

/**
 * Plan a walkable path between two points on the current floor.
 * Returns an array of {x,z} waypoints (excluding the start) or null.
 */
export function planPath(world, blockers, from, to) {
  if (!world || !from || !to || !blockers) return null;
  const grid = gridFor(world, blockers);
  const bounds = world.bounds || grid;
  // Straight shot: nothing between here and there, so walk the line instead of
  // detouring through grid cells. This keeps routes visibly direct.
  const goalFree = inside(to.x, to.z, blockers, bounds);
  if (goalFree && clearLine(grid, from, to)) return [{ x: to.x, z: to.z }];
  const startCell = nearestFree(grid, cellOf(grid, from.x, from.z).i, cellOf(grid, from.x, from.z).j);
  const goalCell = nearestFree(grid, cellOf(grid, to.x, to.z).i, cellOf(grid, to.x, to.z).j);
  if (!startCell || !goalCell) return null;
  if (startCell.i === goalCell.i && startCell.j === goalCell.j) {
    // Same cell: a straight walk to the exact point when the line is clear.
    const direct = goalFree ? [{ x: to.x, z: to.z }] : null;
    if (direct && clearLine(grid, from, to)) return direct;
  }
  const total = grid.w * grid.h;
  const gScore = new Float32Array(total).fill(Infinity);
  const came = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const startIdx = startCell.j * grid.w + startCell.i;
  const goalIdx = goalCell.j * grid.w + goalCell.i;
  const heap = [];
  gScore[startIdx] = 0;
  const h = (i, j) => {
    const dx = Math.abs(i - goalCell.i);
    const dz = Math.abs(j - goalCell.j);
    return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz);
  };
  heapPush(heap, { idx: startIdx, i: startCell.i, j: startCell.j, f: h(startCell.i, startCell.j) });
  const dirs = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
  ];
  let found = false;
  let guard = 0;
  while (heap.length && guard < total * 4) {
    guard += 1;
    const cur = heapPop(heap);
    if (closed[cur.idx]) continue;
    closed[cur.idx] = 1;
    if (cur.idx === goalIdx) { found = true; break; }
    for (const [di, dj, cost] of dirs) {
      const ni = cur.i + di;
      const nj = cur.j + dj;
      if (ni < 0 || nj < 0 || ni >= grid.w || nj >= grid.h) continue;
      const nIdx = nj * grid.w + ni;
      if (closed[nIdx] || !grid.free[nIdx]) continue;
      if (di !== 0 && dj !== 0) {
        if (!grid.free[cur.j * grid.w + ni] || !grid.free[nj * grid.w + cur.i]) continue;
      }
      const next = gScore[cur.idx] + cost;
      if (next >= gScore[nIdx]) continue;
      gScore[nIdx] = next;
      came[nIdx] = cur.idx;
      heapPush(heap, { idx: nIdx, i: ni, j: nj, f: next + h(ni, nj) });
    }
  }
  if (!found) return null;
  const cells = [];
  let walk = goalIdx;
  while (walk !== -1 && cells.length < total) {
    cells.push(walk);
    if (walk === startIdx) break;
    walk = came[walk];
  }
  cells.reverse();
  const raw = cells.map((idx) => centerOf(grid, idx % grid.w, Math.floor(idx / grid.w)));
  // Finish exactly where the person clicked, if that spot is walkable.
  const goalPoint = inside(to.x, to.z, blockers, world.bounds || grid) ? { x: to.x, z: to.z } : raw[raw.length - 1];
  const points = smooth(grid, [...raw, goalPoint]);
  const out = points.filter((p, i) => i > 0);
  if (!out.length && goalPoint) out.push(goalPoint);
  return out;
}
