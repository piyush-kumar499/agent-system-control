'use client';

/*
 * Procedural ambient population: instanced seated workers plus a handful of
 * animated roamers that walk, pause and turn around their rooms.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ProcFigure, hashString } from './possessionActors';

const PALETTE = ['#3b6790', '#4f6b7a', '#6b5b8f', '#7a5a4a', '#3d7a6c', '#7c4b5e', '#4a5f86', '#6b6f4a'];
const dummy = new THREE.Object3D();

export function ProcCrowd({ seats, baseY, excludeIds, switchMode, onPick }) {
  const visible = useMemo(() => {
    const list = [];
    const seen = new Set();
    for (const seat of seats || []) {
      if (excludeIds.has(seat.agentId) || seen.has(seat.agentId)) continue;
      seen.add(seat.agentId);
      list.push(seat);
    }
    return list;
  }, [seats, excludeIds]);

  const torso = useRef();
  const head = useRef();
  const count = visible.length;

  useEffect(() => {
    if (!torso.current || !head.current || !count) return;
    const col = new THREE.Color();
    for (let i = 0; i < count; i += 1) {
      const s = visible[i];
      const sc = s.scale || 1;
      dummy.rotation.set(0, s.rot || 0, 0);
      dummy.scale.setScalar(sc);
      dummy.position.set(s.x, 0.7 * sc, s.z);
      dummy.updateMatrix();
      torso.current.setMatrixAt(i, dummy.matrix);
      dummy.position.set(s.x, 1.2 * sc, s.z);
      dummy.updateMatrix();
      head.current.setMatrixAt(i, dummy.matrix);
      col.set(PALETTE[hashString(s.agentId) % PALETTE.length]);
      torso.current.setColorAt(i, col);
      col.set('#e5bd97');
      head.current.setColorAt(i, col);
    }
    torso.current.instanceMatrix.needsUpdate = true;
    head.current.instanceMatrix.needsUpdate = true;
    if (torso.current.instanceColor) torso.current.instanceColor.needsUpdate = true;
    if (head.current.instanceColor) head.current.instanceColor.needsUpdate = true;
  }, [visible, count]);

  if (!count) return null;
  const pick = switchMode ? (e) => {
    if (e.instanceId === undefined) return;
    e.stopPropagation();
    const seat = visible[e.instanceId];
    if (seat) onPick?.(seat.agentId);
  } : undefined;
  return (
    <group position={[0, baseY, 0]}>
      <instancedMesh
        key={`t${count}`}
        ref={torso}
        args={[undefined, undefined, count]}
        castShadow
        frustumCulled={false}
        onPointerDown={pick}
      >
        <capsuleGeometry args={[0.17, 0.42, 3, 8]} />
        <meshStandardMaterial color="#ffffff" roughness={0.85} />
      </instancedMesh>
      <instancedMesh
        key={`h${count}`}
        ref={head}
        args={[undefined, undefined, count]}
        castShadow
        frustumCulled={false}
        onPointerDown={pick}
      >
        <sphereGeometry args={[0.145, 10, 8]} />
        <meshStandardMaterial color="#ffffff" roughness={0.8} />
      </instancedMesh>
    </group>
  );
}

export function buildRoamerPaths(world, seats, excludeIds, max = 6) {
  const roomsById = new Map((world.roomsInfo || []).map((r) => [r.id, r]));
  const out = [];
  const usedRooms = new Set();
  for (const seat of seats || []) {
    if (out.length >= max) break;
    if (excludeIds.has(seat.agentId) || usedRooms.has(seat.roomId)) continue;
    const room = roomsById.get(seat.roomId);
    if (!room) continue;
    const inset = 0.5;
    const x0 = room.x0 + inset;
    const x1 = room.x1 - inset;
    const z0 = room.z0 + inset;
    const z1 = room.z1 - inset;
    if (x1 - x0 < 1.4 || z1 - z0 < 1.4) continue;
    usedRooms.add(seat.roomId);
    out.push({
      id: seat.agentId,
      roomId: seat.roomId,
      points: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => new THREE.Vector3(x, 0, z)),
      offset: out.length * 1.37 + (hashString(seat.agentId) % 5) * 0.31,
    });
  }
  return out;
}

function Roamer({ path, baseY, reducedMotion, onPick }) {
  const group = useRef();
  const walk = useRef({ amp: 0, run: false, type: false });
  const state = useRef({
    idx: 1,
    pos: path.points[0].clone(),
    heading: 0,
    pause: 0.6 + (path.offset % 2),
    t: path.offset,
  });
  const color = useMemo(() => PALETTE[hashString(path.id) % PALETTE.length], [path.id]);

  useFrame((_, delta) => {
    const g = group.current;
    if (!g) return;
    const dt = Math.min(delta, 0.05);
    const st = state.current;
    if (reducedMotion) {
      walk.current.amp = 0;
    } else if (st.pause > 0) {
      st.pause -= dt;
      walk.current.amp = 0;
    } else {
      const target = path.points[st.idx];
      const dx = target.x - st.pos.x;
      const dz = target.z - st.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.12) {
        st.idx = (st.idx + 1) % path.points.length;
        st.pause = 1.2 + (Math.sin(st.t * 2.3) * 0.5 + 0.5) * 2.2;
        walk.current.amp = 0;
      } else {
        const step = Math.min(dist, 1.25 * dt);
        st.pos.x += (dx / dist) * step;
        st.pos.z += (dz / dist) * step;
        st.heading = Math.atan2(dx, dz);
        walk.current.amp = 1;
      }
      st.t += dt;
    }
    walk.current.type = false;
    g.position.set(st.pos.x, baseY, st.pos.z);
    g.rotation.y = st.heading;
  });

  return (
    <group
      ref={group}
      position={[path.points[0].x, baseY, path.points[0].z]}
      onClick={onPick ? (e) => { e.stopPropagation(); onPick(path.id); } : undefined}
    >
      <ProcFigure color={color} walkRef={walk} phase={path.offset} reducedMotion={reducedMotion} />
      {onPick ? (
        <mesh position={[0, 1.05, 0]}>
          <boxGeometry args={[0.85, 2.05, 0.85]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      ) : null}
    </group>
  );
}

export function ProcRoamers({ paths, baseY, reducedMotion, switchMode, onPick }) {
  if (!paths?.length) return null;
  return (
    <>
      {paths.map((p) => (
        <Roamer
          key={p.id}
          path={p}
          baseY={baseY}
          reducedMotion={reducedMotion}
          onPick={switchMode ? onPick : null}
        />
      ))}
    </>
  );
}
