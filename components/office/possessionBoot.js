import {
  applyOverrides, blockersFor, loadLayoutStore, loadParkedStore, startFor,
} from './possessionWorld';

export function computeBlockersByFloor(worlds, layoutStore, shell) {
  const map = new Map();
  for (const [num, world] of worlds) {
    const ov = layoutStore?.[shell]?.[String(num)] || {};
    const items = applyOverrides(world.items, ov, world.bounds);
    map.set(num, blockersFor(world, items));
  }
  return map;
}

export function computeBoot({ worlds, floorNumbers, agents, validIds, shell, initialId, initialFloor }) {
  const parked = loadParkedStore(shell, validIds);
  const layoutStore = loadLayoutStore();
  const blockersByFloor = computeBlockersByFloor(worlds, layoutStore, shell);
  const hasAgent = (id) => agents.some((a) => a.agentId === id);
  const activeId = initialId === 'guide' || (initialId && hasAgent(initialId)) ? initialId : 'guide';
  let start = startFor(activeId, { worlds, parked, blockersByFloor, guide: true });
  const firstFloor = floorNumbers[0] || 1;
  if (activeId === 'guide' && !parked.guide) {
    const wanted = worlds.has(initialFloor) ? initialFloor : firstFloor;
    const w = worlds.get(wanted);
    if (w) start = { floor: wanted, x: w.gate.x, z: w.gate.z, heading: w.gate.heading };
  }
  if (!worlds.has(start.floor)) {
    const w = worlds.get(firstFloor);
    start = { floor: firstFloor, x: w?.lift?.x || 0, z: w?.lift?.z || 0, heading: 0 };
  }
  return {
    parked,
    layoutStore,
    activeId,
    floor: start.floor,
    spawn: { key: 1, x: start.x, z: start.z, heading: start.heading },
  };
}
