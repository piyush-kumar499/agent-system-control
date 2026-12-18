'use client';

/*
 * Procedural office population renderer.
 *
 * The behaviour (seats, wander routes, meetings) lives in `possessionSim`;
 * this file draws one independent figure per character and streams its live
 * pose into `liveRef` for the minimap.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { ProcFigure, hashString } from './possessionActors';

const PALETTE = ['#3b6790', '#4f6b7a', '#6b5b8f', '#7a5a4a', '#3d7a6c', '#7c4b5e', '#4a5f86', '#6b6f4a'];

export function simAgents(sim) {
  if (!sim) return [];
  return [...sim.state.values()].filter((st) => st.agent).map((st) => st.id);
}

function SimCharacter({ sim, id, baseY, reducedMotion, onPick, register }) {
  const st = sim.state.get(id);
  const group = useRef();
  const walk = useRef({ amp: 0, run: false, type: true });
  const [seated, setSeated] = useState(st?.mode === 'seated');
  const color = useMemo(() => PALETTE[hashString(id) % PALETTE.length], [id]);
  const phase = useMemo(() => (hashString(id) % 12) / 11, [id]);

  // One shared frame loop drives every figure (see SimCrowd); this component
  // only hands its group and seat setter to the registry.
  useEffect(() => {
    register(id, { group, walk, setSeated, mode: st?.mode === 'seated' ? 'seated' : 'walk' });
    return () => register(id, null);
  }, [id, register, st]);

  // Figures never cast shadows: with a couple of thousand of them the shadow
  // pass alone costs more than it adds, and the ambient look reads fine.
  useEffect(() => {
    group.current?.traverse((o) => { o.castShadow = false; });
  }, [seated]);

  if (!st) return null;
  return (
    <group
      ref={group}
      position={[st.pose.x, baseY, st.pose.z]}
      rotation={[0, st.pose.heading || 0, 0]}
      onClick={onPick ? (e) => { e.stopPropagation(); onPick(id); } : undefined}
    >
      {seated ? (
        <group position={[0, 0.12, 0]}>
          <ProcFigure color={color} phase={phase} seated seatedHeight={0.5} walkRef={walk} reducedMotion={reducedMotion} />
        </group>
      ) : (
        <ProcFigure color={color} phase={phase} walkRef={walk} reducedMotion={reducedMotion} />
      )}
      {onPick ? (
        <mesh position={[0, 1.05, 0]}>
          <boxGeometry args={[0.85, 2.05, 0.85]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      ) : null}
    </group>
  );
}

/* Runs the shared behaviour scheduler once per frame. */
export function SimTick({ sim, reducedMotion }) {
  useFrame((_, delta) => {
    sim?.update?.(delta, reducedMotion);
  });
  return null;
}

export function SimCrowd({ sim, baseY, reducedMotion, switchMode, onPick, liveRef }) {
  const ids = useMemo(() => simAgents(sim), [sim]);
  const registry = useRef(new Map());
  const register = useCallback((id, entry) => {
    if (entry) registry.current.set(id, entry);
    else registry.current.delete(id);
  }, []);

  // A single frame loop for the whole crowd: 2000 individual useFrames plus
  // 2000 setState calls per frame is what dragged the frame budget down.
  useFrame(() => {
    const rows = registry.current;
    if (!rows.size) return;
    const live = liveRef?.current;
    for (const [id, entry] of rows) {
      const cur = sim.state.get(id);
      const g = entry.group.current;
      if (!cur || !g) continue;
      const wantSeated = cur.mode === 'seated';
      if (entry.mode !== cur.mode) {
        entry.mode = cur.mode;
        entry.setSeated(wantSeated);
      }
      g.position.x = cur.pose.x;
      g.position.y = baseY;
      g.position.z = cur.pose.z;
      g.rotation.y = cur.pose.heading || 0;
      entry.walk.current.amp = reducedMotion || wantSeated ? 0 : 1;
      if (live) live.set(id, { x: cur.pose.x, z: cur.pose.z, heading: cur.pose.heading || 0 });
    }
  });

  if (!sim || !ids.length) return null;
  return (
    <group>
      {ids.map((id) => (
        <SimCharacter
          key={id}
          sim={sim}
          id={id}
          baseY={baseY}
          reducedMotion={reducedMotion}
          onPick={switchMode ? onPick : null}
          register={register}
        />
      ))}
    </group>
  );
}

/* Static seat markers for characters that are currently sitting at a desk. */
export function simSeatDots(sim) {
  if (!sim) return [];
  const out = [];
  for (const st of sim.state.values()) {
    if (!st.agent || st.mode !== 'seated') continue;
    out.push({ id: st.id, x: st.pose.x, z: st.pose.z });
  }
  return out;
}
