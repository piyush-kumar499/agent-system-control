'use client';

/*
 * Furniture rendering + Arrange mode (select, drag on floor, rotate, persist).
 * The real shell uses the detailed GLB props; procedural floors use instanced
 * primitives so thousands of desks stay cheap.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Monitor, PM, Prop } from './Office3D';
import { GLB_FOR_KIND, itemBox } from './possessionWorld';

const MAT = {
  wood: new THREE.MeshStandardMaterial({ color: '#b5875c', roughness: 0.68 }),
  woodDark: new THREE.MeshStandardMaterial({ color: '#8d6e4f', roughness: 0.75 }),
  metal: new THREE.MeshStandardMaterial({ color: '#364152', roughness: 0.55, metalness: 0.3 }),
  chair: new THREE.MeshStandardMaterial({ color: '#2d3a4e', roughness: 0.8 }),
  screen: PM.screen,
  dark: PM.monitor,
  white: new THREE.MeshStandardMaterial({ color: '#eef2f7', roughness: 0.5 }),
  frame: new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.55, metalness: 0.2 }),
  pot: new THREE.MeshStandardMaterial({ color: '#8a5a3b', roughness: 0.85 }),
  leaf: new THREE.MeshStandardMaterial({ color: '#2f7a55', roughness: 0.88 }),
  leafDark: new THREE.MeshStandardMaterial({ color: '#226046', roughness: 0.9 }),
  blue: new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.35, metalness: 0.3 }),
  amber: new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.35, metalness: 0.3, emissive: '#92400e', emissiveIntensity: 0.35 }),
  glass: new THREE.MeshStandardMaterial({
    color: '#9cc6e3', roughness: 0.12, metalness: 0.45, transparent: true, opacity: 0.3, depthWrite: false,
  }),
  rug: new THREE.MeshStandardMaterial({ color: '#6f5f72', roughness: 0.95 }),
};

const box = (args, pos, mat) => ({ geom: 'box', args, pos, mat });
const cyl = (args, pos, mat) => ({ geom: 'cyl', args, pos, mat });
const ico = (args, pos, mat) => ({ geom: 'ico', args, pos, mat });

/* Local geometry parts (unit scale) for each procedural furniture kind. */
const PROC_PARTS = {
  pdesk: [
    box([1.52, 0.07, 0.78], [0, 0.76, 0], MAT.wood),
    box([0.08, 0.74, 0.62], [-0.62, 0.37, 0], MAT.metal),
    box([0.08, 0.74, 0.62], [0.62, 0.37, 0], MAT.metal),
    box([1.2, 0.36, 0.04], [0, 0.52, -0.32], MAT.metal),
  ],
  pchair: [
    box([0.52, 0.08, 0.5], [0, 0.46, 0], MAT.chair),
    box([0.5, 0.5, 0.07], [0, 0.78, -0.24], MAT.chair),
    cyl([0.05, 0.05, 0.42, 8], [0, 0.23, 0], MAT.metal),
    cyl([0.26, 0.26, 0.05, 10], [0, 0.03, 0], MAT.metal),
  ],
  pmonitor: [
    box([0.54, 0.34, 0.05], [0, 0.34, 0], MAT.dark),
    box([0.46, 0.26, 0.02], [0, 0.34, 0.036], MAT.screen),
    box([0.07, 0.2, 0.07], [0, 0.1, 0], MAT.dark),
    box([0.3, 0.03, 0.2], [0, 0.015, 0], MAT.dark),
  ],
  whiteboard: [
    box([1.86, 1.02, 0.05], [0, 0, 0], MAT.frame),
    box([1.74, 0.9, 0.055], [0, 0, 0.004], MAT.white),
  ],
  bookshelf: [
    box([0.92, 1.6, 0.34], [0, 0.8, 0], MAT.wood),
    box([0.82, 0.36, 0.36], [0, 0.42, 0], MAT.woodDark),
    box([0.82, 0.36, 0.36], [0, 0.92, 0], MAT.woodDark),
    box([0.82, 0.36, 0.36], [0, 1.42, 0], MAT.woodDark),
  ],
  plant_large: [
    cyl([0.26, 0.2, 0.44, 12], [0, 0.22, 0], MAT.pot),
    ico([0.44, 1], [0, 1.02, 0], MAT.leaf),
    ico([0.32, 1], [0.2, 1.38, 0.08], MAT.leafDark),
  ],
  plant_small: [
    cyl([0.17, 0.13, 0.28, 10], [0, 0.14, 0], MAT.pot),
    ico([0.27, 1], [0, 0.62, 0], MAT.leaf),
  ],
  sofa: [
    box([2.0, 0.42, 0.9], [0, 0.3, 0], MAT.chair),
    box([2.0, 0.5, 0.22], [0, 0.7, -0.34], MAT.chair),
  ],
  coffee_table: [box([1.08, 0.08, 0.6], [0, 0.44, 0], MAT.wood), box([0.9, 0.38, 0.42], [0, 0.2, 0], MAT.woodDark)],
  work_table: [box([2.15, 0.08, 0.92], [0, 0.78, 0], MAT.wood), box([0.09, 0.76, 0.8], [-0.95, 0.38, 0], MAT.metal), box([0.09, 0.76, 0.8], [0.95, 0.38, 0], MAT.metal)],
  stool: [box([0.42, 0.07, 0.42], [0, 0.62, 0], MAT.chair), cyl([0.045, 0.045, 0.6, 8], [0, 0.31, 0], MAT.metal), cyl([0.2, 0.2, 0.05, 10], [0, 0.03, 0], MAT.metal)],
  rack: [box([0.62, 1.9, 0.86], [0, 0.95, 0], MAT.metal), box([0.5, 0.06, 0.7], [0, 1.2, 0.2], MAT.screen), box([0.5, 0.06, 0.7], [0, 0.8, 0.2], MAT.screen)],
  crate: [box([0.95, 0.85, 0.9], [0, 0.425, 0], MAT.woodDark), box([1.0, 0.07, 0.95], [0, 0.86, 0], MAT.wood)],
  cabinet: [box([0.5, 1.9, 1.4], [0, 0.95, 0], MAT.frame), box([0.52, 0.05, 1.2], [0, 0.65, 0], MAT.metal), box([0.52, 0.05, 1.2], [0, 1.3, 0], MAT.metal)],
  desk: [
    box([1.52, 0.07, 0.78], [0, 0.76, 0], MAT.wood),
    box([0.08, 0.74, 0.62], [-0.62, 0.37, 0], MAT.metal),
    box([0.08, 0.74, 0.62], [0.62, 0.37, 0], MAT.metal),
    box([1.2, 0.36, 0.04], [0, 0.52, -0.32], MAT.metal),
  ],
  chair: [
    box([0.52, 0.08, 0.5], [0, 0.46, 0], MAT.chair),
    box([0.5, 0.5, 0.07], [0, 0.78, -0.24], MAT.chair),
    cyl([0.05, 0.05, 0.42, 8], [0, 0.23, 0], MAT.metal),
    cyl([0.26, 0.26, 0.05, 10], [0, 0.03, 0], MAT.metal),
  ],
  monitor: [
    box([0.54, 0.34, 0.05], [0, 0.34, 0], MAT.dark),
    box([0.46, 0.26, 0.02], [0, 0.34, 0.036], MAT.screen),
    box([0.07, 0.2, 0.07], [0, 0.1, 0], MAT.dark),
    box([0.3, 0.03, 0.2], [0, 0.015, 0], MAT.dark),
  ],
  meeting_table: [
    box([3.2, 0.09, 1.3], [0, 0.76, 0], MAT.wood),
    box([0.1, 0.74, 0.9], [-1.25, 0.37, 0], MAT.metal),
    box([0.1, 0.74, 0.9], [1.25, 0.37, 0], MAT.metal),
  ],
  high_table: [
    box([1.4, 0.08, 0.7], [0, 1.02, 0], MAT.wood),
    box([0.07, 1.0, 0.6], [-0.55, 0.5, 0], MAT.metal),
    box([0.07, 1.0, 0.6], [0.55, 0.5, 0], MAT.metal),
    box([1.15, 0.05, 0.05], [0, 0.28, 0], MAT.metal),
  ],
  desk_exec: [
    box([2.0, 0.09, 0.95], [0, 0.76, 0], MAT.woodDark),
    box([0.12, 0.74, 0.9], [-0.9, 0.37, 0], MAT.woodDark),
    box([0.12, 0.74, 0.9], [0.9, 0.37, 0], MAT.woodDark),
  ],
  reception_desk: [
    box([2.8, 0.1, 0.9], [0, 1.0, 0], MAT.wood),
    box([2.8, 0.92, 0.09], [0, 0.5, -0.4], MAT.woodDark),
    box([2.6, 0.06, 0.75], [0, 0.35, 0], MAT.metal),
  ],
  directory_sign: [
    box([0.8, 0.6, 0.06], [0, 0, 0], MAT.frame),
    box([0.72, 0.5, 0.02], [0, 0, 0.04], MAT.white),
  ],
  wall_display: [
    box([1.7, 1.0, 0.06], [0, 0, 0], MAT.frame),
    box([1.58, 0.88, 0.02], [0, 0, 0.04], MAT.screen),
  ],
  glass_panel: [
    box([2.2, 2.05, 0.06], [0, 1.05, 0], MAT.glass),
    box([2.24, 0.08, 0.09], [0, 2.09, 0], MAT.frame),
    box([2.24, 0.06, 0.09], [0, 0.04, 0], MAT.frame),
  ],
  rug: [
    box([3.0, 0.02, 2.0], [0, 0.012, 0], MAT.rug),
    box([2.9, 0.01, 1.9], [0, 0.025, 0], MAT.woodDark),
  ],
};

function partGeometry(part) {
  if (part.geom === 'box') return <boxGeometry args={part.args} />;
  if (part.geom === 'cyl') return <cylinderGeometry args={[part.args[0], part.args[1], part.args[2], part.args[3] || 10]} />;
  return <icosahedronGeometry args={part.args} />;
}

function itemBaseY(item) {
  return (item.kind === 'pmonitor' ? item.elev || 0 : (item.kind === 'whiteboard' || item.kind === 'wall_display' || item.kind === 'directory_sign') ? item.elev || 0 : 0);
}

/* ── Instanced procedural furniture kind ──────────────────────────────── */

function ProcKind({ kind, items, arrange, api, onItemDown, onItemHover, onItemOut }) {
  const parts = PROC_PARTS[kind] || [box([0.8, 0.8, 0.8], [0, 0.4, 0], MAT.wood)];
  const meshes = useRef([]);
  const localMats = useMemo(() => {
    const dummy = new THREE.Object3D();
    return parts.map((p) => {
      dummy.position.set(p.pos[0], p.pos[1], p.pos[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      return dummy.matrix.clone();
    });
  }, [parts]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const writeItem = (index, x, z, rot) => {
    const item = itemsRef.current[index];
    if (!item) return;
    const dummy = new THREE.Object3D();
    const mat = new THREE.Matrix4();
    const yBase = itemBaseY(item);
    for (let pi = 0; pi < parts.length; pi += 1) {
      const mesh = meshes.current[pi];
      if (!mesh) continue;
      dummy.position.set(x, yBase, z);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.setScalar(item.scale || 1);
      dummy.updateMatrix();
      mat.copy(dummy.matrix).multiply(localMats[pi]);
      mesh.setMatrixAt(index, mat);
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  useEffect(() => {
    api.current = api.current || {};
    api.current.proc = api.current.proc || {};
    const indices = new Map();
    items.forEach((it, i) => indices.set(it.id, i));
    api.current.proc[kind] = {
      update: (id, x, z, rot) => {
        const i = indices.get(id);
        if (i === undefined) return;
        const it = itemsRef.current[i];
        if (it) { it.liveX = x; it.liveZ = z; if (rot !== undefined) it.liveRot = rot; }
        writeItem(i, x, z, rot !== undefined ? rot : it?.rot || 0);
      },
      itemAt: (instanceId) => itemsRef.current[instanceId] || null,
    };
    for (let i = 0; i < items.length; i += 1) writeItem(i, items[i].x, items[i].z, items[i].rot || 0);
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!items.length) return null;
  return (
    <group>
      {parts.map((part, pi) => (
        <instancedMesh
          key={pi}
          ref={(m) => { meshes.current[pi] = m; }}
          args={[undefined, undefined, items.length]}
          material={part.mat}
          castShadow
          receiveShadow
          frustumCulled={false}
          onPointerDown={arrange ? (e) => {
            if (e.instanceId === undefined) return;
            const it = itemsRef.current[e.instanceId];
            if (it) onItemDown(e, { ...it, x: it.liveX ?? it.x, z: it.liveZ ?? it.z });
          } : undefined}
          onPointerOver={arrange ? (e) => {
            e.stopPropagation();
            if (e.instanceId === undefined) return;
            const it = itemsRef.current[e.instanceId];
            if (it) onItemHover(it, e);
          } : undefined}
          onPointerOut={arrange ? (e) => {
            e.stopPropagation();
            onItemOut();
          } : undefined}
        >
          {partGeometry(part)}
        </instancedMesh>
      ))}
    </group>
  );
}

function RealItem({ item, arrange, register, onItemDown, onItemHover, onItemOut }) {
  if (item.kind === 'pmonitor') {
    return (
      <group
        ref={(g) => register(item.id, g)}
        position={[item.x, item.elev || 0, item.z]}
        rotation={[0, item.rot || 0, 0]}
        onPointerDown={arrange ? (e) => onItemDown(e, item) : undefined}
        onPointerOver={arrange ? (e) => { e.stopPropagation(); onItemHover(item, e); } : undefined}
        onPointerOut={arrange ? (e) => { e.stopPropagation(); onItemOut(); } : undefined}
      >
        <Monitor position={[0, 0, 0]} scale={item.scale} />
      </group>
    );
  }
  const glb = GLB_FOR_KIND[item.kind];
  if (!glb) return null;
  return (
    <group
      ref={(g) => register(item.id, g)}
      position={[item.x, item.elev || 0, item.z]}
      rotation={[0, item.rot || 0, 0]}
      onPointerDown={arrange ? (e) => onItemDown(e, item) : undefined}
      onPointerOver={arrange ? (e) => { e.stopPropagation(); onItemHover(item, e); } : undefined}
      onPointerOut={arrange ? (e) => { e.stopPropagation(); onItemOut(); } : undefined}
    >
      <Prop url={`/office-assets/furniture/${glb}`} position={[0, 0, 0]} rotation={[0, 0, 0]} scale={item.scale} />
    </group>
  );
}

/* ── Selection ring + clickable 3D rotate handles ─────────────────────── */

function SelectionTools({ item, selRef, onRotate, onLabel }) {
  const r = Math.max(item.footprint?.[0] || 0.6, item.footprint?.[1] || 0.6) * 0.5 + 0.3;
  const hx = r + 0.55;
  const stop = (e) => e.stopPropagation();
  const handle = (dir, x, rotZ) => (
    <group
      position={[x, 0.62, 0]}
      onPointerDown={(e) => { stop(e); onRotate(item.id, dir * Math.PI / 4); }}
      onPointerOver={(e) => { stop(e); onLabel(dir < 0 ? 'Rotate −45°' : 'Rotate +45°', e); }}
      onPointerOut={(e) => { stop(e); onLabel(null); }}
    >
      <mesh rotation={[Math.PI / 2, 0, 0]} material={dir < 0 ? MAT.blue : MAT.amber}>
        <cylinderGeometry args={[0.28, 0.28, 0.08, 20]} />
      </mesh>
      <mesh position={[dir * 0.03, 0, 0.1]} rotation={[0, 0, rotZ]} material={dir < 0 ? MAT.blue : MAT.amber}>
        <coneGeometry args={[0.17, 0.32, 4]} />
      </mesh>
    </group>
  );
  return (
    <group ref={selRef} position={[item.x, 0.035, item.z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={30}>
        <ringGeometry args={[r, r + 0.09, 44]} />
        <meshBasicMaterial color="#fbbf24" transparent opacity={0.9} depthTest={false} toneMapped={false} />
      </mesh>
      {handle(-1, -hx, Math.PI / 2)}
      {handle(1, hx, -Math.PI / 2)}
    </group>
  );
}

/* ── All furniture on the floor + drag controller ─────────────────────── */

export default function ItemsLayer({
  world, items, baseY, arrange, selectedId, onSelect, onCommit, onHover, onLabel,
}) {
  const { camera, gl } = useThree();
  const selRef = useRef();
  const groups = useRef(new Map());
  const procApi = useRef({});
  const drag = useRef(null);
  const latest = useRef({});
  latest.current = { items, world, baseY, onSelect, onCommit };

  const register = (id, g) => {
    if (g) groups.current.set(id, g);
    else groups.current.delete(id);
  };

  const liveSet = (item, x, z) => {
    if (world.shell === 'real') {
      const g = groups.current.get(item.id);
      if (g) { g.position.x = x; g.position.z = z; }
    } else {
      const api = procApi.current.proc?.[item.kind];
      api?.update(item.id, x, z);
    }
    if (selRef.current) selRef.current.position.set(x, 0.035, z);
  };

  const canPlace = (item, x, z) => {
    const w = latest.current.world;
    const cand = { ...item, x, z };
    const box = itemBox(cand);
    const b = w.bounds;
    if (box.x0 < b.x0 + 0.1 || box.x1 > b.x1 - 0.1 || box.z0 < b.z0 + 0.1 || box.z1 > b.z1 - 0.1) return false;
    for (const wall of w.walls) {
      if (box.x0 < wall.x1 - 0.02 && box.x1 > wall.x0 + 0.02 && box.z0 < wall.z1 - 0.02 && box.z1 > wall.z0 + 0.02) return false;
    }
    for (const p of w.partitions || []) {
      const px0 = p.x - p.w / 2; const px1 = p.x + p.w / 2;
      const pz0 = p.z - p.d / 2; const pz1 = p.z + p.d / 2;
      if (box.x0 < px1 - 0.01 && box.x1 > px0 + 0.01 && box.z0 < pz1 - 0.01 && box.z1 > pz0 + 0.01) return false;
    }
    return true;
  };

  const beginDrag = (e, item) => {
    if (!arrange || e.button > 0) return;
    e.stopPropagation();
    latest.current.onSelect?.(item.id);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -baseY);
    const hit = new THREE.Vector3();
    if (!e.ray.intersectPlane(plane, hit)) return;
    drag.current = {
      id: item.id,
      item,
      offsetX: hit.x - item.x,
      offsetZ: hit.z - item.z,
      x: item.x,
      z: item.z,
      moved: false,
    };
    const dom = gl.domElement;
    const move = (ev) => {
      const d = drag.current;
      if (!d) return;
      const rect = dom.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
      const p = new THREE.Vector3();
      if (!ray.ray.intersectPlane(plane, p)) return;
      const b = latest.current.world.bounds;
      const tx = Math.min(b.x1 - 0.15, Math.max(b.x0 + 0.15, p.x - d.offsetX));
      const tz = Math.min(b.z1 - 0.15, Math.max(b.z0 + 0.15, p.z - d.offsetZ));
      if (!canPlace(d.item, tx, tz)) return;
      d.x = tx; d.z = tz; d.moved = true;
      liveSet(d.item, tx, tz);
    };
    const up = () => {
      const d = drag.current;
      drag.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!d) return;
      if (d.moved) latest.current.onCommit?.(d.id, { x: d.x, z: d.z, rot: d.item.rot || 0 });
      else liveSet(d.item, d.item.x, d.item.z);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const hoverItem = (item, e) => {
    const ne = e?.nativeEvent || e;
    onHover?.({
      title: `${item.label}${item.roomName ? ` · ${item.roomName}` : ''}`,
      sub: 'Drag to move · use the round handles to rotate',
      x: ne?.clientX ?? 0, y: ne?.clientY ?? 0,
    });
  };
  const leaveItem = () => onHover?.(null);

  const handleRotate = (id, delta) => {
    const it = latest.current.items.find((i) => i.id === id);
    if (!it) return;
    liveSet(it, it.x, it.z);
    latest.current.onCommit?.(id, { x: it.x, z: it.z, rot: (it.rot || 0) + delta });
  };

  const selItem = arrange && selectedId ? items.find((i) => i.id === selectedId) : null;

  const procGroups = useMemo(() => {
    if (world.shell === 'real') return [];
    const map = new Map();
    for (const it of items) {
      if (!map.has(it.kind)) map.set(it.kind, []);
      map.get(it.kind).push(it);
    }
    return [...map.entries()];
  }, [items, world.shell]);

  useEffect(() => {
    if (!arrange) { drag.current = null; onHover?.(null); }
  }, [arrange]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <group>
      {world.shell === 'real'
        ? items.map((item) => (
          <RealItem
            key={item.id}
            item={item}
            arrange={arrange}
            register={register}
            onItemDown={beginDrag}
            onItemHover={hoverItem}
            onItemOut={leaveItem}
          />
        ))
        : procGroups.map(([kind, list]) => (
          <ProcKind
            key={kind}
            kind={kind}
            items={list}
            arrange={arrange}
            api={procApi}
            onItemDown={beginDrag}
            onItemHover={hoverItem}
            onItemOut={leaveItem}
          />
        ))}
      {selItem ? (
        <SelectionTools
          key={selItem.id}
          item={selItem}
          selRef={selRef}
          onRotate={handleRotate}
          onLabel={(txt, e) => {
            if (!txt) { leaveItem(); return; }
            const ne = e?.nativeEvent || e;
            onHover?.({ title: txt, sub: 'Click to rotate 45°', x: ne?.clientX ?? 0, y: ne?.clientY ?? 0 });
          }}
        />
      ) : null}
    </group>
  );
}
