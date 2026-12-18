'use client';

/*
 * Characters for possession mode: GLB actors in the real shell and light
 * procedural figures (including instanced crowds) in the procedural building.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PM, SpriteLabel, avatarFor, avatarSeed, clipFor } from './Office3D';

const ASSETS = '/office-assets';
export const CHAR_MODELS = ['ch-architect', 'ch-designer', 'ch-qa', 'ch-ceo'];

export function hashString(s) {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

export function modelForChar(char) {
  if (!char) return 'ch-qa';
  if (char.isGuide) return 'ch-qa';
  return avatarFor(char.id || 'x');
}

/** Load one of the four GLB actors, optionally gold-tinted for the guide. */
export function useCharacterModel(modelKey, guide = false) {
  const { scene, animations } = useGLTF(`${ASSETS}/characters/${modelKey}.glb`);
  const model = useMemo(() => {
    const clone = cloneSkinned(scene);
    const mats = new Map();
    let defaultHair = null;
    const hairs = [];
    clone.traverse((node) => {
      if (typeof node.userData?.kantor_default_hair === 'string') defaultHair = node.userData.kantor_default_hair;
      if (node.name?.startsWith('hair_')) hairs.push(node);
    });
    clone.traverse((node) => {
      if (node.name === 'lod1') node.visible = false;
      if (node.isMesh || node.isSkinnedMesh) {
        node.castShadow = true;
        node.receiveShadow = false;
        if (node.isSkinnedMesh) node.frustumCulled = false;
        if (guide) {
          const src = node.material;
          if (src && !mats.has(src)) {
            const m = src.clone();
            // Strong gold multiplier over the atlas texture so the guide reads clearly gold.
            if (m.color) m.color.set('#f0b64a');
            if (m.emissive) {
              m.emissive = new THREE.Color('#5a3608');
              m.emissiveIntensity = 0.22;
            }
            m.roughness = Math.min(typeof m.roughness === 'number' ? m.roughness : 0.75, 0.55);
            m.needsUpdate = true;
            mats.set(src, m);
          }
          if (src) node.material = mats.get(src);
        }
      }
    });
    for (const hair of hairs) hair.visible = !defaultHair || hair.name === `hair_${defaultHair}`;
    return clone;
  }, [scene, guide]);
  return { model, animations };
}

const CLIP_CHAIN = {
  walk: ['walk', 'run', 'idle'],
  run: ['run', 'walk', 'idle'],
  turn: ['turn', 'idle'],
  idle: ['idle', 'stand', 'sit'],
  sit: ['sit', 'idle'],
  wave: ['wave', 'talk', 'idle'],
};

function playClip(actions, mixer, clip, current, reducedMotion) {
  if (!actions || !mixer) return current;
  if (mixer.timeScale !== (reducedMotion ? 0 : 1)) mixer.timeScale = reducedMotion ? 0 : 1;
  if (clip === current) return current;
  const chain = CLIP_CHAIN[clip] || [clip, 'idle'];
  let next = null;
  let key = null;
  for (const k of chain) {
    if (actions[k]) { next = actions[k]; key = k; break; }
  }
  if (!next) return current;
  if (current && actions[current] && actions[current] !== next) actions[current].fadeOut(0.16);
  next.reset().fadeIn(0.18).play();
  return key;
}

/* ── Controlled actor: real shell GLB ─────────────────────────────────── */

function RealControlledActor({ rt, baseY, camMode, char, onSelfClick, reducedMotion, arrange }) {
  const modelKey = useMemo(() => modelForChar(char), [char]);
  const { model, animations } = useCharacterModel(modelKey, Boolean(char?.isGuide));
  const group = useRef();
  const { actions, mixer } = useAnimations(animations, group);
  const current = useRef(null);

  useFrame((_, delta) => {
    const r = rt.current;
    const g = group.current;
    if (!g) return;
    g.position.set(r.x, baseY, r.z);
    g.rotation.y = r.heading;
    g.visible = camMode !== 'first';
    let want = 'idle';
    if (r.seatedItemId) want = 'sit';
    else if (r.moving) want = r.running ? 'run' : 'walk';
    else if (r.turnTimer > 0) want = 'turn';
    current.current = playClip(actions, mixer, want, current.current, reducedMotion);
  });

  useEffect(() => {
    // A freshly swapped-in model must restart its clips (walk/run/turn/sit).
    current.current = null;
  }, [modelKey]);

  useEffect(() => () => {
    if (mixer) mixer.stopAllAction();
  }, [mixer]);

  const camModeLabel = camMode !== 'first' ? (
    <SpriteLabel
      title={char?.name || (char?.isGuide ? 'Office Guide' : 'Character')}
      subtitle="You · click for controls"
      accent={char?.isGuide ? '#fbbf24' : '#a78bfa'}
      dot
      position={[0, 2.16, 0]}
      width={0.86}
    />
  ) : null;
  return (
    <group ref={group}>
      <group>
        <primitive object={model} />
      </group>
      {camModeLabel}
      {camMode !== 'first' && !arrange ? (
        <mesh
          position={[0, 1.05, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelfClick?.();
          }}
        >
          <boxGeometry args={[1.0, 2.15, 1.0]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      ) : null}
    </group>
  );
}

/* ── Procedural figure (controlled, parked, roamers) ──────────────────── */

const PROC_GUIDE_BODY = new THREE.MeshStandardMaterial({ color: '#d99a32', roughness: 0.62, metalness: 0.15 });
const PROC_GUIDE_TRIM = new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#f59e0b', emissiveIntensity: 0.45, roughness: 0.4 });
const PROC_SKIN = new THREE.MeshStandardMaterial({ color: '#e5bd97', roughness: 0.8 });
const PROC_HAIR = new THREE.MeshStandardMaterial({ color: '#2a211b', roughness: 0.9 });
const PROC_LEGS = new THREE.MeshStandardMaterial({ color: '#2f3a4d', roughness: 0.82 });

export function ProcFigure({
  color = '#3b6790', guide = false, badge = false, seated = false, seatedHeight = 0.48,
  phase = 0, walkRef = null, animate = false, reducedMotion = false,
}) {
  const swingL = useRef();
  const swingR = useRef();
  const armL = useRef();
  const armR = useRef();
  const torso = useRef();
  const bodyMat = useMemo(
    () => (guide ? PROC_GUIDE_BODY : new THREE.MeshStandardMaterial({ color, roughness: 0.85 })),
    [guide, color],
  );
  useEffect(() => () => { if (!guide) bodyMat.dispose(); }, [bodyMat, guide]);

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime + phase * 2.3;
    const st = walkRef?.current || { amp: 0, seated: false };
    const amp = reducedMotion ? 0 : st.amp;
    if (seated) {
      if (swingL.current) swingL.current.rotation.x = -1.35;
      if (swingR.current) swingR.current.rotation.x = -1.35;
      if (armL.current) armL.current.rotation.x = -1.05 + (reducedMotion ? 0 : Math.sin(t * 5.5) * 0.09 * (st.type ? 1 : 0.25));
      if (armR.current) armR.current.rotation.x = -1.05 + (reducedMotion ? 0 : Math.sin(t * 5.5 + 1.1) * 0.09 * (st.type ? 1 : 0.25));
      if (torso.current) torso.current.position.y = 0.58;
      return;
    }
    if (swingL.current) swingL.current.rotation.x = Math.sin(t * (st.run ? 12 : 8)) * 0.7 * amp;
    if (swingR.current) swingR.current.rotation.x = -Math.sin(t * (st.run ? 12 : 8)) * 0.7 * amp;
    if (armL.current) armL.current.rotation.x = -Math.sin(t * (st.run ? 12 : 8)) * 0.55 * amp;
    if (armR.current) armR.current.rotation.x = Math.sin(t * (st.run ? 12 : 8)) * 0.55 * amp;
    if (torso.current) {
      torso.current.position.y = 1.08 + (amp ? Math.abs(Math.sin(t * (st.run ? 12 : 8))) * 0.035 * amp : (reducedMotion ? 0 : Math.sin(t * 1.8) * 0.012));
    }
  });

  const hipY = seated ? seatedHeight : 0.9;
  return (
    <group>
      <group ref={torso} position={[0, 1.08, 0]}>
        <mesh castShadow material={bodyMat}>
          <capsuleGeometry args={[0.19, 0.5, 4, 10]} />
        </mesh>
        {guide || badge ? (
          <mesh position={[0, 0.08, 0.215]} material={guide ? PROC_GUIDE_TRIM : PROC_HAIR}>
            <boxGeometry args={[0.17, 0.2, 0.04]} />
          </mesh>
        ) : null}
        <mesh position={[0, 0.48, 0]} castShadow material={PROC_SKIN}>
          <sphereGeometry args={[0.155, 14, 12]} />
        </mesh>
        <mesh position={[0, 0.6, -0.02]} castShadow material={guide ? PROC_GUIDE_BODY : PROC_HAIR}>
          <cylinderGeometry args={[0.17, 0.18, 0.09, 14]} />
        </mesh>
      </group>
      <group ref={armL} position={[-0.26, 1.3, 0]}>
        <mesh position={[0, -0.24, 0]} castShadow material={bodyMat}>
          <capsuleGeometry args={[0.06, 0.32, 4, 8]} />
        </mesh>
      </group>
      <group ref={armR} position={[0.26, 1.3, 0]}>
        <mesh position={[0, -0.24, 0]} castShadow material={bodyMat}>
          <capsuleGeometry args={[0.06, 0.32, 4, 8]} />
        </mesh>
      </group>
      <group ref={swingL} position={[-0.1, hipY, 0]}>
        <mesh position={[0, -0.42, 0]} castShadow material={PROC_LEGS}>
          <capsuleGeometry args={[0.075, 0.58, 4, 8]} />
        </mesh>
      </group>
      <group ref={swingR} position={[0.1, hipY, 0]}>
        <mesh position={[0, -0.42, 0]} castShadow material={PROC_LEGS}>
          <capsuleGeometry args={[0.075, 0.58, 4, 8]} />
        </mesh>
      </group>
    </group>
  );
}

function ProcControlledActor({ rt, baseY, camMode, char, onSelfClick, reducedMotion, arrange }) {
  const group = useRef();
  const walk = useRef({ amp: 0, run: false, type: false });
  const [seated, setSeated] = useState(false);
  const seatedRef = useRef(false);
  const bodyColor = useMemo(() => {
    const palette = ['#3b6790', '#4f6b7a', '#6b5b8f', '#7a5a4a', '#3d7a6c', '#7c4b5e'];
    return palette[hashString(char?.id || 'x') % palette.length];
  }, [char]);
  useEffect(() => { seatedRef.current = false; setSeated(false); }, [char?.id]);
  useFrame(() => {
    const r = rt.current;
    const g = group.current;
    if (!g) return;
    g.position.set(r.x, baseY, r.z);
    g.rotation.y = r.heading;
    g.visible = camMode !== 'first';
    walk.current.amp = r.seatedItemId ? 0 : r.moving ? 1 : 0;
    walk.current.run = Boolean(r.running);
    walk.current.type = true;
    const now = Boolean(r.seatedItemId);
    if (now !== seatedRef.current) {
      seatedRef.current = now;
      setSeated(now);
    }
  });
  return (
    <group ref={group}>
      {seated ? (
        <group position={[0, 0.12, 0]}>
          <ProcFigure color={bodyColor} guide={Boolean(char?.isGuide)} badge={Boolean(char?.isGuide)} seated seatedHeight={0.5} walkRef={walk} reducedMotion={reducedMotion} />
        </group>
      ) : (
        <ProcFigure color={bodyColor} guide={Boolean(char?.isGuide)} badge={Boolean(char?.isGuide)} walkRef={walk} reducedMotion={reducedMotion} />
      )}
      {camMode !== 'first' ? (
        <SpriteLabel
          title={char?.name || (char?.isGuide ? 'Office Guide' : 'Character')}
          subtitle="You · click for controls"
          accent={char?.isGuide ? '#fbbf24' : '#a78bfa'}
          dot
          position={[0, 2.16, 0]}
          width={0.86}
        />
      ) : null}
      {camMode !== 'first' && !arrange ? (
        <mesh
          position={[0, 1.05, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelfClick?.();
          }}
        >
          <boxGeometry args={[0.95, 2.1, 0.95]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      ) : null}
    </group>
  );
}

export { RealControlledActor, ProcControlledActor };

/* ── Ambient GLB agents seated in the real shell ──────────────────────── */

export function AmbientSeatGlb({ agent, seat, baseY, reducedMotion, onPick }) {
  const modelKey = avatarFor(agent.agentId);
  const { model, animations } = useCharacterModel(modelKey, false);
  const group = useRef();
  const { actions, mixer } = useAnimations(animations, group);
  useEffect(() => {
    if (!actions || !mixer) return undefined;
    const wanted = clipFor(agent.state, avatarSeed(agent.agentId));
    const a = actions[wanted] || actions.sit || actions.idle;
    if (a) {
      a.reset();
      if (a.loop === THREE.LoopOnce) a.setLoop(THREE.LoopRepeat, Infinity);
      a.fadeIn(0.25).play();
    }
    return () => {
      if (a) a.fadeOut(0.2);
    };
  }, [actions, mixer, agent.state, agent.agentId]);
  useEffect(() => {
    if (mixer) mixer.timeScale = reducedMotion ? 0 : 1;
  }, [mixer, reducedMotion]);
  return (
    <group position={[seat.x, baseY, seat.z]} rotation={[0, seat.rot, 0]}>
      <group ref={group}>
        <primitive object={model} />
      </group>
      {onPick ? (
        <mesh
          position={[0, 1.05, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onPick(agent.agentId);
          }}
        >
          <boxGeometry args={[1.0, 2.15, 1.0]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      ) : null}
    </group>
  );
}

/* ── Parked characters ────────────────────────────────────────────────── */

export function ParkedGlb({ id, pose, baseY, char, reducedMotion }) {
  const modelKey = useMemo(() => modelForChar({ id, isGuide: char?.isGuide }), [id, char]);
  const { model, animations } = useCharacterModel(modelKey, Boolean(char?.isGuide));
  const group = useRef();
  const { actions, mixer } = useAnimations(animations, group);
  useEffect(() => {
    if (!actions || !mixer) return undefined;
    const a = actions.idle || actions.wave || actions.sit;
    if (!a) return undefined;
    a.reset().fadeIn(0.3).play();
    mixer.timeScale = reducedMotion ? 0 : 1;
    return () => { a.fadeOut(0.25); };
  }, [actions, mixer, reducedMotion]);
  return (
    <group position={[pose.x, baseY, pose.z]} rotation={[0, pose.heading, 0]}>
      <group ref={group}>
        <primitive object={model} />
      </group>
      <SpriteLabel
        title={char?.name || (char?.isGuide ? 'Office Guide' : 'Parked')}
        subtitle="Parked · click to take over"
        accent={char?.isGuide ? '#fbbf24' : '#94a3b8'}
        dot
        position={[0, 2.1, 0]}
        width={0.9}
      />
    </group>
  );
}

export function ParkedProc({ id, pose, baseY, char }) {
  const color = useMemo(() => {
    const palette = ['#3b6790', '#4f6b7a', '#6b5b8f', '#7a5a4a', '#3d7a6c', '#7c4b5e'];
    return palette[hashString(id || 'x') % palette.length];
  }, [id]);
  return (
    <group position={[pose.x, baseY, pose.z]} rotation={[0, pose.heading, 0]}>
      <ProcFigure color={color} guide={Boolean(char?.isGuide)} badge={Boolean(char?.isGuide)} phase={hashString(id) % 7} reducedMotion />
      <SpriteLabel
        title={char?.name || (char?.isGuide ? 'Office Guide' : 'Parked')}
        subtitle="Parked · click to take over"
        accent={char?.isGuide ? '#fbbf24' : '#94a3b8'}
        dot
        position={[0, 2.1, 0]}
        width={0.9}
      />
    </group>
  );
}

export { PM };
