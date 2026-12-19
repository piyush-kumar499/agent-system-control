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
      subtitle="You · in control"
      accent={char?.isGuide ? '#fbbf24' : '#a78bfa'}
      dot
      position={[0, 2.16, 0]}
      width={0.98}
      minScreenDist={6.5}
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
const PROC_SKINS = ['#f0cfae', '#e3b98f', '#cf9c72', '#b47b52', '#8d5b3b'].map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.72 }),
);
const PROC_HAIRS = ['#241c17', '#3a2a1e', '#4d3826', '#1a1a1c', '#6b4a2f', '#8a6b4a'].map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.86 }),
);
const PROC_TROUSERS = ['#2f3a4d', '#39404a', '#45413a', '#2c3442'].map(
  (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.84 }),
);
const PROC_SHOES = new THREE.MeshStandardMaterial({ color: '#171b22', roughness: 0.6 });
const PROC_BELT = new THREE.MeshStandardMaterial({ color: '#2a2119', roughness: 0.7 });
const PROC_COLLAR = new THREE.MeshStandardMaterial({ color: '#e9e5da', roughness: 0.82 });
const PROC_MOUTH = new THREE.MeshStandardMaterial({ color: '#8a4f45', roughness: 0.8 });
const PROC_EYES = new THREE.MeshStandardMaterial({ color: '#1f2329', roughness: 0.4 });

export function ProcFigure({
  color = '#3b6790', guide = false, badge = false, seated = false, seatedHeight = 0.48,
  phase = 0, walkRef = null, animate = false, reducedMotion = false,
}) {
  const swingL = useRef();
  const swingR = useRef();
  const kneeL = useRef();
  const kneeR = useRef();
  const armL = useRef();
  const armR = useRef();
  const torso = useRef();
  const bodyMat = useMemo(
    () => (guide ? PROC_GUIDE_BODY : new THREE.MeshStandardMaterial({ color, roughness: 0.85 })),
    [guide, color],
  );
  const look = useMemo(() => {
    const k = Math.abs(Math.floor(Number(phase) * 7.13)) % 12;
    return {
      skin: PROC_SKINS[k % PROC_SKINS.length],
      hair: PROC_HAIRS[(k * 5 + 1) % PROC_HAIRS.length],
      trousers: PROC_TROUSERS[(k * 3) % PROC_TROUSERS.length],
      style: k % 4,
    };
  }, [phase]);
  useEffect(() => () => { if (!guide) bodyMat.dispose(); }, [bodyMat, guide]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime + phase * 2.3;
    const st = walkRef?.current || { amp: 0, run: false, type: false };
    const amp = reducedMotion ? 0 : st.amp;
    if (seated) {
      if (swingL.current) swingL.current.rotation.x = -1.35;
      if (swingR.current) swingR.current.rotation.x = -1.35;
      if (kneeL.current) kneeL.current.rotation.x = 1.3;
      if (kneeR.current) kneeR.current.rotation.x = 1.3;
      if (armL.current) armL.current.rotation.x = -1.12 + (reducedMotion ? 0 : Math.sin(t * 5.5) * 0.08 * (st.type ? 1 : 0.25));
      if (armR.current) armR.current.rotation.x = -1.12 + (reducedMotion ? 0 : Math.sin(t * 5.5 + 1.1) * 0.08 * (st.type ? 1 : 0.25));
      if (torso.current) torso.current.position.y = 0.58;
      return;
    }
    const speed = st.run ? 12 : 8;
    const s = Math.sin(t * speed);
    if (swingL.current) swingL.current.rotation.x = s * 0.58 * amp;
    if (swingR.current) swingR.current.rotation.x = -s * 0.58 * amp;
    if (kneeL.current) kneeL.current.rotation.x = Math.max(0, -s) * 0.72 * amp;
    if (kneeR.current) kneeR.current.rotation.x = Math.max(0, s) * 0.72 * amp;
    if (armL.current) armL.current.rotation.x = -s * 0.46 * amp;
    if (armR.current) armR.current.rotation.x = s * 0.46 * amp;
    if (torso.current) {
      torso.current.position.y = 1.08 + (amp ? Math.abs(s) * 0.032 * amp : (reducedMotion ? 0 : Math.sin(t * 1.8) * 0.012));
    }
  });

  const hipY = seated ? seatedHeight : 0.84;
  return (
    <group>
      <group ref={torso} position={[0, seated ? 0.58 : 1.08, 0]}>
        {/* Hips and belt */}
        <mesh position={[0, -0.25, 0]} scale={[1, 1, 0.74]} castShadow material={look.trousers}>
          <cylinderGeometry args={[0.165, 0.185, 0.2, 16]} />
        </mesh>
        <mesh position={[0, -0.155, 0]} scale={[1, 1, 0.75]} castShadow material={PROC_BELT}>
          <cylinderGeometry args={[0.172, 0.172, 0.055, 16]} />
        </mesh>
        {/* Tapered shirt torso and shoulders */}
        <mesh scale={[1, 1, 0.7]} castShadow material={bodyMat}>
          <cylinderGeometry args={[0.205, 0.145, 0.46, 18]} />
        </mesh>
        <mesh position={[0, 0.205, 0]} scale={[0.228, 0.092, 0.128]} castShadow material={bodyMat}>
          <sphereGeometry args={[1, 16, 10]} />
        </mesh>
        <mesh position={[0, 0.01, 0.153]} castShadow material={PROC_COLLAR}>
          <boxGeometry args={[0.022, 0.34, 0.008]} />
        </mesh>
        {guide || badge ? (
          <mesh position={[0.085, 0.075, 0.148]} material={guide ? PROC_GUIDE_TRIM : PROC_COLLAR}>
            <boxGeometry args={[0.085, 0.115, 0.018]} />
          </mesh>
        ) : null}
        {/* Arms mounted INSIDE torso at the exact shoulder joint so they always move & sit with the body */}
        <group ref={armL} position={[-0.215, 0.205, 0]} rotation={[0, 0, 0.055]}>
          <mesh castShadow material={bodyMat}>
            <sphereGeometry args={[0.06, 10, 10]} />
          </mesh>
          <mesh position={[0, -0.11, 0]} castShadow material={bodyMat}>
            <capsuleGeometry args={[0.052, 0.19, 4, 10]} />
          </mesh>
          <mesh position={[0, -0.245, 0]} castShadow material={bodyMat}>
            <sphereGeometry args={[0.05, 10, 8]} />
          </mesh>
          <mesh position={[0, -0.365, 0.004]} castShadow material={look.skin}>
            <capsuleGeometry args={[0.042, 0.17, 4, 10]} />
          </mesh>
          <mesh position={[0, -0.48, 0.008]} scale={[0.9, 1.05, 0.72]} castShadow material={look.skin}>
            <sphereGeometry args={[0.05, 10, 8]} />
          </mesh>
        </group>
        <group ref={armR} position={[0.215, 0.205, 0]} rotation={[0, 0, -0.055]}>
          <mesh castShadow material={bodyMat}>
            <sphereGeometry args={[0.06, 10, 10]} />
          </mesh>
          <mesh position={[0, -0.11, 0]} castShadow material={bodyMat}>
            <capsuleGeometry args={[0.052, 0.19, 4, 10]} />
          </mesh>
          <mesh position={[0, -0.245, 0]} castShadow material={bodyMat}>
            <sphereGeometry args={[0.05, 10, 8]} />
          </mesh>
          <mesh position={[0, -0.365, 0.004]} castShadow material={look.skin}>
            <capsuleGeometry args={[0.042, 0.17, 4, 10]} />
          </mesh>
          <mesh position={[0, -0.48, 0.008]} scale={[0.9, 1.05, 0.72]} castShadow material={look.skin}>
            <sphereGeometry args={[0.05, 10, 8]} />
          </mesh>
        </group>
        {/* Collar, neck and head */}
        <mesh position={[0, 0.262, 0]} scale={[1, 1, 0.9]} material={PROC_COLLAR}>
          <cylinderGeometry args={[0.082, 0.072, 0.052, 14]} />
        </mesh>
        <mesh position={[0, 0.318, 0]} castShadow material={look.skin}>
          <cylinderGeometry args={[0.055, 0.06, 0.1, 12]} />
        </mesh>
        <group position={[0, 0.49, 0]}>
          <mesh scale={[1, 1.08, 0.97]} castShadow material={look.skin}>
            <sphereGeometry args={[0.155, 18, 14]} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.152, -0.002, 0]} scale={[0.48, 1, 0.8]} castShadow material={look.skin}>
              <sphereGeometry args={[0.032, 10, 8]} />
            </mesh>
          ))}
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.055, 0.016, 0.141]} material={PROC_EYES}>
              <sphereGeometry args={[0.015, 10, 8]} />
            </mesh>
          ))}
          <mesh position={[0, -0.012, 0.152]} rotation={[Math.PI / 2, 0, 0]} castShadow material={look.skin}>
            <coneGeometry args={[0.019, 0.048, 8]} />
          </mesh>
          <mesh position={[0, -0.068, 0.142]} material={PROC_MOUTH}>
            <boxGeometry args={[0.045, 0.008, 0.008]} />
          </mesh>
          <mesh position={[0, 0.048, -0.004]} castShadow material={look.hair}>
            <sphereGeometry args={[0.161, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.46]} />
          </mesh>
          {/* Hair covering the back and sides of the head down to the nape. */}
          <mesh position={[0, -0.005, -0.045]} scale={[1, 1.01, 0.85]} castShadow material={look.hair}>
            <sphereGeometry args={[0.162, 18, 12]} />
          </mesh>
          {look.style === 1 ? (
            <mesh position={[0, -0.005, -0.13]} castShadow material={look.hair}>
              <sphereGeometry args={[0.072, 10, 8]} />
            </mesh>
          ) : null}
          {look.style === 2 ? (
            <>
              <mesh position={[-0.115, -0.025, -0.025]} scale={[0.7, 1.15, 0.8]} castShadow material={look.hair}>
                <sphereGeometry args={[0.075, 10, 8]} />
              </mesh>
              <mesh position={[0.115, -0.025, -0.025]} scale={[0.7, 1.15, 0.8]} castShadow material={look.hair}>
                <sphereGeometry args={[0.075, 10, 8]} />
              </mesh>
            </>
          ) : null}
          {look.style === 3 ? (
            <mesh position={[0, -0.115, -0.095]} scale={[1, 1.25, 0.62]} castShadow material={look.hair}>
              <sphereGeometry args={[0.115, 12, 10]} />
            </mesh>
          ) : null}
        </group>
      </group>
      {/* Legs: thigh, knee, calf and shoe */}
      <group ref={swingL} position={[-0.095, hipY, 0]}>
        <mesh position={[0, -0.2, 0]} castShadow material={look.trousers}>
          <capsuleGeometry args={[0.078, 0.3, 4, 10]} />
        </mesh>
        <group ref={kneeL} position={[0, -0.4, 0]}>
          <mesh scale={[1, 1, 1.06]} castShadow material={look.trousers}>
            <sphereGeometry args={[0.073, 12, 10]} />
          </mesh>
          <mesh position={[0, -0.19, 0]} castShadow material={look.trousers}>
            <capsuleGeometry args={[0.064, 0.26, 4, 10]} />
          </mesh>
          <mesh position={[0, -0.39, 0.035]} castShadow material={PROC_SHOES}>
            <boxGeometry args={[0.115, 0.075, 0.23]} />
          </mesh>
        </group>
      </group>
      <group ref={swingR} position={[0.095, hipY, 0]}>
        <mesh position={[0, -0.2, 0]} castShadow material={look.trousers}>
          <capsuleGeometry args={[0.078, 0.3, 4, 10]} />
        </mesh>
        <group ref={kneeR} position={[0, -0.4, 0]}>
          <mesh scale={[1, 1, 1.06]} castShadow material={look.trousers}>
            <sphereGeometry args={[0.073, 12, 10]} />
          </mesh>
          <mesh position={[0, -0.19, 0]} castShadow material={look.trousers}>
            <capsuleGeometry args={[0.064, 0.26, 4, 10]} />
          </mesh>
          <mesh position={[0, -0.39, 0.035]} castShadow material={PROC_SHOES}>
            <boxGeometry args={[0.115, 0.075, 0.23]} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

function ProcControlledActor({ rt, baseY, camMode, char, onSelfClick, reducedMotion, arrange }) {
  const group = useRef();
  const walk = useRef({ amp: 0, run: false, type: false });
  const [seated, setSeated] = useState(false);
  const seatedRef = useRef(false);
  const seed = useMemo(() => hashString(char?.id || 'guide'), [char?.id]);
  const lookPhase = useMemo(() => (seed % 12) / 11, [seed]);
  const bodyColor = useMemo(() => {
    const palette = ['#3b6790', '#4f6b7a', '#6b5b8f', '#7a5a4a', '#3d7a6c', '#7c4b5e'];
    return palette[seed % palette.length];
  }, [seed]);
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
          <ProcFigure
            color={bodyColor}
            guide={Boolean(char?.isGuide)}
            badge={Boolean(char?.isGuide)}
            phase={lookPhase}
            seated
            seatedHeight={0.5}
            walkRef={walk}
            reducedMotion={reducedMotion}
          />
        </group>
      ) : (
        <ProcFigure
          color={bodyColor}
          guide={Boolean(char?.isGuide)}
          badge={Boolean(char?.isGuide)}
          phase={lookPhase}
          walkRef={walk}
          reducedMotion={reducedMotion}
        />
      )}
      {camMode !== 'first' ? (
        <SpriteLabel
          title={char?.name || (char?.isGuide ? 'Office Guide' : 'Character')}
          subtitle="You · in control"
          accent={char?.isGuide ? '#fbbf24' : '#a78bfa'}
          dot
          position={[0, 2.16, 0]}
          width={0.98}
          minScreenDist={6.5}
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
        width={1.0}
        minScreenDist={6.5}
      />
    </group>
  );
}

export function ParkedProc({ id, pose, baseY, char }) {
  const seed = hashString(id || 'x');
  const lookPhase = (hashString(`${id || 'x'}:look`) % 12) / 11;
  const bodyColor = ['#3b6790', '#4f6b7a', '#6b5b8f', '#7a5a4a', '#3d7a6c', '#7c4b5e'][seed % 6];
  return (
    <group position={[pose.x, baseY, pose.z]} rotation={[0, pose.heading, 0]}>
      <ProcFigure
        color={bodyColor}
        guide={Boolean(char?.isGuide)}
        badge={Boolean(char?.isGuide)}
        phase={lookPhase}
        reducedMotion
      />
      <SpriteLabel
        title={char?.name || (char?.isGuide ? 'Office Guide' : 'Parked')}
        subtitle="Parked · click to take over"
        accent={char?.isGuide ? '#fbbf24' : '#94a3b8'}
        dot
        position={[0, 2.1, 0]}
        width={1.0}
        minScreenDist={6.5}
      />
    </group>
  );
}

export { PM };
