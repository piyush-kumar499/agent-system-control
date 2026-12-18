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
const SKIN_TONES = ['#f0cfae', '#e3b98f', '#cf9c72', '#b47b52', '#8d5b3b'];
const HAIR_TONES = ['#241c17', '#3a2a1e', '#4d3826', '#1a1a1c', '#6b4a2f', '#8a6b4a'];
const dummy = new THREE.Object3D();
dummy.rotation.order = 'YXZ';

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
  const hair = useRef();
  const neck = useRef();
  const arms = useRef();
  const count = visible.length;

  useEffect(() => {
    if (!torso.current || !head.current || !count) return;
    const col = new THREE.Color();
    for (let i = 0; i < count; i += 1) {
      const s = visible[i];
      const sc = s.scale || 1;
      const yaw = s.rot || 0;
      const skin = SKIN_TONES[hashString(s.agentId) % SKIN_TONES.length];
      const hairCol = HAIR_TONES[hashString(`${s.agentId}:hair`) % HAIR_TONES.length];
      const shirt = PALETTE[hashString(s.agentId) % PALETTE.length];

      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(sc);
      dummy.position.set(s.x, 0.8 * sc, s.z);
      dummy.updateMatrix();
      torso.current.setMatrixAt(i, dummy.matrix);
      torso.current.setColorAt(i, col.set(shirt));

      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(sc, sc * 1.08, sc * 0.96);
      dummy.position.set(s.x, 1.25 * sc, s.z);
      dummy.updateMatrix();
      head.current.setMatrixAt(i, dummy.matrix);
      head.current.setColorAt(i, col.set(skin));

      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.position.set(s.x, 1.13 * sc, s.z);
      dummy.updateMatrix();
      neck.current.setMatrixAt(i, dummy.matrix);
      neck.current.setColorAt(i, col.set(skin));

      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(sc, sc * 0.72, sc * 0.94);
      dummy.position.set(s.x, 1.315 * sc, s.z);
      dummy.updateMatrix();
      hair.current.setMatrixAt(i, dummy.matrix);
      hair.current.setColorAt(i, col.set(hairCol));

      for (let a = 0; a < 2; a += 1) {
        const lx = a === 0 ? -0.185 : 0.185;
        const lz = 0.085;
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        dummy.rotation.set(-0.62, yaw, 0);
        dummy.scale.setScalar(sc);
        dummy.position.set(s.x + lx * cos + lz * sin, 0.93 * sc, s.z - lx * sin + lz * cos);
        dummy.updateMatrix();
        arms.current.setMatrixAt(i * 2 + a, dummy.matrix);
        arms.current.setColorAt(i * 2 + a, col.set(shirt));
      }
    }
    torso.current.instanceMatrix.needsUpdate = true;
    head.current.instanceMatrix.needsUpdate = true;
    hair.current.instanceMatrix.needsUpdate = true;
    neck.current.instanceMatrix.needsUpdate = true;
    arms.current.instanceMatrix.needsUpdate = true;
    for (const mesh of [torso, head, hair, neck, arms]) {
      if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    }
  }, [visible, count]);

  if (!count) return null;
  const pick = switchMode ? (e) => {
    if (e.instanceId === undefined) return;
    e.stopPropagation();
    const seat = visible[e.instanceId];
    if (seat) onPick?.(seat.agentId);
  } : undefined;
  const armPick = switchMode ? (e) => {
    if (e.instanceId === undefined) return;
    e.stopPropagation();
    const seat = visible[Math.floor(e.instanceId / 2)];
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
        <cylinderGeometry args={[0.19, 0.145, 0.5, 16]} />
        <meshStandardMaterial color="#ffffff" roughness={0.84} />
      </instancedMesh>
      <instancedMesh
        key={`h${count}`}
        ref={head}
        args={[undefined, undefined, count]}
        castShadow
        frustumCulled={false}
        onPointerDown={pick}
      >
        <sphereGeometry args={[0.145, 14, 12]} />
        <meshStandardMaterial color="#ffffff" roughness={0.76} />
      </instancedMesh>
      <instancedMesh
        key={`n${count}`}
        ref={neck}
        args={[undefined, undefined, count]}
        castShadow
        frustumCulled={false}
        onPointerDown={pick}
      >
        <cylinderGeometry args={[0.052, 0.058, 0.09, 10]} />
        <meshStandardMaterial color="#ffffff" roughness={0.76} />
      </instancedMesh>
      <instancedMesh
        key={`r${count}`}
        ref={hair}
        args={[undefined, undefined, count]}
        castShadow
        frustumCulled={false}
        onPointerDown={pick}
      >
        <sphereGeometry args={[0.152, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
        <meshStandardMaterial color="#ffffff" roughness={0.88} />
      </instancedMesh>
      <instancedMesh
        key={`a${count}`}
        ref={arms}
        args={[undefined, undefined, count * 2]}
        castShadow
        frustumCulled={false}
        onPointerDown={armPick}
      >
        <capsuleGeometry args={[0.045, 0.26, 4, 8]} />
        <meshStandardMaterial color="#ffffff" roughness={0.84} />
      </instancedMesh>
    </group>
  );
}

export function buildRoamerPaths(world, seats, excludeIds, max = 6) {
  const roomsById = new Map((world.roomsInfo || []).map((r) => [r.id, r]));
  const out = [];
  const usedRooms = new Set();
  // Open-plan floors have no cells, so walkers follow the clear circulation
  // lanes in front of the desk pods instead of cutting through furniture.
  const openLane = (room) => {
    if (world.compact) return { x0: room.x0 + 2.6, x1: room.x1 - 2.6, z0: 5.45, z1: 6.0 };
    if (room.id === 'open-lounge') return { x0: room.x0 + 3.0, x1: room.x1 - 3.0, z0: 7.45, z1: 8.15 };
    if (room.id === 'open-work') return { x0: room.x0 + 2.0, x1: room.x1 - 1.6, z0: 2.0, z1: 3.1 };
    if (room.id === 'open-focus') return { x0: room.x0 + 1.6, x1: room.x1 - 2.0, z0: 2.0, z1: 3.1 };
    return null;
  };
  for (const seat of seats || []) {
    if (out.length >= max) break;
    if (excludeIds.has(seat.agentId) || usedRooms.has(seat.roomId)) continue;
    const room = roomsById.get(seat.roomId);
    if (!room) continue;
    let x0;
    let x1;
    let z0;
    let z1;
    if (world.openPlan) {
      const lane = openLane(room);
      if (!lane) continue;
      ({ x0, x1, z0, z1 } = lane);
    } else {
      const inset = 0.5;
      x0 = room.x0 + inset;
      x1 = room.x1 - inset;
      z0 = room.z0 + inset;
      z1 = room.z1 - inset;
    }
    if (x1 - x0 < 1.4 || z1 - z0 < 0.4) continue;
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

function Roamer({ path, baseY, reducedMotion, onPick, liveRef }) {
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

  useEffect(() => {
    if (!liveRef) return undefined;
    liveRef.current.set(path.id, { x: path.points[0].x, z: path.points[0].z, heading: 0 });
    return () => { liveRef.current.delete(path.id); };
  }, [liveRef, path]);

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
    if (liveRef) liveRef.current.set(path.id, { x: st.pos.x, z: st.pos.z, heading: st.heading });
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

export function ProcRoamers({ paths, baseY, reducedMotion, switchMode, onPick, liveRef }) {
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
          liveRef={liveRef}
        />
      ))}
    </>
  );
}
