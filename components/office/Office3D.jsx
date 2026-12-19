'use client';

/*
 * Real-asset 3D virtual office.
 *
 * Assets are self-hosted under /office-assets (MIT / CC0 — see credits).
 * Nothing is fetched from a third-party host at runtime.
 */
import { Suspense, forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, OrbitControls, useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { STATE_COLORS, STATE_LABELS } from '@/lib/office';
import OFFICE_LAYOUT from '../../public/office-assets/layout.json';
import { GLB_FOR_KIND, COMPACT_FRONT_Z0, COMPACT_FRONT_Z1, buildProcWorld } from './possessionWorld';

const ASSETS = '/office-assets';
const AVATARS = ['ch-architect', 'ch-designer', 'ch-qa', 'ch-ceo'];
const REAL_MAX_AGENTS = 25;

// Procedural multi-floor office dimensions (metres).
const RW = 10.5;
const RD = 7.2;
const FLOOR_H = 4.2;
const PITCH_X = RW + 0.16;
const GAP_Z = RD + 2.6;
const WALL_H = 2.6;
const DOOR_H = 2.05;
const DOOR_W = 1.15;
const FLOOR_PALETTE = ['#c9bda6', '#bcc4c0', '#c8bfae', '#c3c4cf', '#c9c0b2', '#cfc5b6'];

const NO_RAYCAST = () => null;
// Shared facade opacity (0 = hidden/zoomed in, 1 = opaque wide view). Interior
// labels hide while the shell is opaque so they never float above the roof.
const FACADE_VIS = { k: 0 };

function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2; }
function deg(rad) { return (rad * 180) / Math.PI; }

export function avatarFor(id) {
  let hash = 0;
  for (const ch of String(id)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATARS[hash % AVATARS.length];
}

export function avatarSeed(id) {
  let hash = 7;
  for (const ch of String(id)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash;
}

export function clipFor(state, seed = 0) {
  if (state === 'working') return seed % 3 === 0 ? 'type' : 'type_fast';
  if (state === 'error') return 'surprised';
  if (state === 'waiting') return seed % 2 ? 'read' : 'coffee';
  return 'sit';
}

function agentAccent(state) {
  return STATE_COLORS[state] || STATE_COLORS.idle;
}

function roomAccent(desks) {
  if (desks.some((d) => d.state === 'error')) return STATE_COLORS.error;
  if (desks.some((d) => d.state === 'waiting')) return STATE_COLORS.waiting;
  if (desks.some((d) => d.state === 'working')) return STATE_COLORS.working;
  return '#8ea2c0';
}

function roomSubtitle(desks) {
  const n = desks.length;
  const working = desks.filter((d) => d.state === 'working').length;
  return `${n} ${n === 1 ? 'agent' : 'agents'} · ${working} working`;
}

/* â”€â”€ World-space label sprites (no DOM overlays over the office) â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function useLabelTexture({ title, subtitle, accent, dot }) {
  const texture = useMemo(() => {
    const W = 512;
    const H = subtitle ? 176 : 128;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    roundRect(ctx, 8, 8, W - 16, H - 16, 38);
    ctx.fillStyle = 'rgba(7, 12, 23, 0.9)';
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = accent || '#7c6cf6';
    ctx.stroke();
    let tx = 34;
    if (dot) {
      ctx.beginPath();
      ctx.arc(tx + 14, H / 2, 15, 0, Math.PI * 2);
      ctx.fillStyle = accent || '#94a3b8';
      ctx.fill();
      tx += 46;
    }
    const family = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    const maxW = W - tx - 30;
    let size = subtitle ? 52 : 58;
    ctx.font = `700 ${size}px ${family}`;
    while (ctx.measureText(title).width > maxW && size > 26) {
      size -= 2;
      ctx.font = `700 ${size}px ${family}`;
    }
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f1f5f9';
    if (subtitle) {
      ctx.fillText(title, tx, H / 2 - 26);
      let subSize = 32;
      ctx.font = `500 ${subSize}px ${family}`;
      while (ctx.measureText(subtitle).width > maxW && subSize > 20) {
        subSize -= 1;
        ctx.font = `500 ${subSize}px ${family}`;
      }
      ctx.fillStyle = '#a8b7cf';
      ctx.fillText(subtitle, tx, H / 2 + 34);
    } else {
      ctx.fillText(title, tx, H / 2 + 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }, [title, subtitle, accent, dot]);

  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

export function SpriteLabel({
  title, subtitle, accent = '#7c6cf6', dot = false, position, width = 2.4, heightRatio = 0.34375,
  visible = true, hideWithin = 0, minScreenDist = 0, interior = false,
}) {
  const tex = useLabelTexture({ title, subtitle, accent, dot });
  const ref = useRef(null);
  const { camera } = useThree();
  const worldPos = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const sprite = ref.current;
    if (!sprite) return;
    let show = !interior || FACADE_VIS.k < 0.55;
    if (hideWithin || minScreenDist) {
      sprite.getWorldPosition(worldPos);
      const dist = camera.position.distanceTo(worldPos);
      if (hideWithin && dist <= hideWithin) show = false;
      if (minScreenDist) {
        // Keep close-up name plates a readable, bounded size instead of letting
        // them swallow the screen when the camera is pushed in by a tight room.
        const k = dist < minScreenDist ? Math.max(0.32, dist / minScreenDist) : 1;
        sprite.scale.set(width * k, width * heightRatio * k, 1);
      }
    }
    sprite.visible = show;
  });
  if (!visible) return null;
  return (
    <sprite ref={ref} position={position} scale={[width, width * heightRatio, 1]} renderOrder={20} raycast={NO_RAYCAST}>
      <spriteMaterial map={tex} transparent depthTest={false} depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

function fitFont(ctx, text, maxWidth, size, weight = 700) {
  const family = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.font = `${weight} ${size}px ${family}`;
  while (ctx.measureText(text).width > maxWidth && size > 18) {
    size -= 2;
    ctx.font = `${weight} ${size}px ${family}`;
  }
  return size;
}

/** Edulari HQ brand board shown on the main building face. */
export function BrandBoard({ position = [0, 4.6, 0], width = 7.6, height = 3.8, rotationY = 0 }) {
  const tex = useMemo(() => {
    const W = 1024;
    const H = 512;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    roundRect(ctx, 8, 8, W - 16, H - 16, 44);
    ctx.fillStyle = 'rgba(7, 12, 23, 0.94)';
    ctx.fill();
    const border = ctx.createLinearGradient(0, 0, W, H);
    border.addColorStop(0, '#7c6cf6');
    border.addColorStop(0.5, '#fbbf24');
    border.addColorStop(1, '#7c6cf6');
    ctx.lineWidth = 8;
    ctx.strokeStyle = border;
    ctx.stroke();

    // Logo mark: rounded square with the Edulari "E" and an orbit dot.
    const bx = 66;
    const by = 132;
    const bs = 248;
    const badge = ctx.createLinearGradient(bx, by, bx + bs, by + bs);
    badge.addColorStop(0, '#4f46e5');
    badge.addColorStop(1, '#7c6cf6');
    roundRect(ctx, bx, by, bs, bs, 54);
    ctx.fillStyle = badge;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 150px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('E', bx + bs / 2, by + bs / 2 + 6);
    ctx.beginPath();
    ctx.arc(bx + bs - 18, by + 18, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    fitFont(ctx, 'EDULARI', 640, 116, 800);
    ctx.fillText('EDULARI', 356, 226);

    ctx.fillStyle = '#fbbf24';
    fitFont(ctx, 'HEAD QUARTER (HQ)', 620, 66, 800);
    ctx.fillText('HEAD QUARTER (HQ)', 356, 336);

    ctx.fillStyle = '#a8b7cf';
    fitFont(ctx, 'Founder · Piyush Chaurasiya', 620, 52, 600);
    ctx.fillText('Founder · Piyush Chaurasiya', 356, 420);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }, []);

  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0, -0.05]}>
        <boxGeometry args={[width + 0.18, height + 0.18, 0.08]} />
        <meshStandardMaterial color="#0b1220" roughness={0.65} />
      </mesh>
      <mesh>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={tex} transparent depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/* â”€â”€ GLB helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

function usePropModel(url) {
  const { scene } = useGLTF(url);
  return useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
    });
    return clone;
  }, [scene]);
}

export function Prop({ url, position, rotation = [0, 0, 0], scale = 1 }) {
  const model = usePropModel(url);
  return <primitive object={model} position={position} rotation={rotation} scale={scale} />;
}

function ShellBuilding({ center }) {
  const { scene } = useGLTF(`${ASSETS}/building/building-L1.glb`);
  const root = useMemo(() => {
    const clone = scene.clone(true);
    const mats = new Map();
    clone.traverse((node) => {
      if (!node.isMesh) return;
      if (!mats.has(node.material)) {
        const mat = node.material.clone();
        mat.side = THREE.DoubleSide;
        if (mat.transparent) {
          mat.opacity = Math.min(mat.opacity ?? 0.5, 0.5);
          mat.depthWrite = false;
          mat.roughness = 0.12;
        } else {
          mat.envMapIntensity = 0.8;
        }
        mats.set(node.material, mat);
      }
      node.material = mats.get(node.material);
      node.castShadow = true;
      node.receiveShadow = true;
    });
    return clone;
  }, [scene]);
  return <primitive object={root} position={[-center[0], 0, -center[2]]} />;
}

/** Coordinated discussion cycles so teammates look like they are talking. */
function useTalkCycle(seatCount, reducedMotion, seed = 0) {
  const pairs = useMemo(() => {
    const ps = [];
    for (let i = 0; i + 1 < seatCount; i += 2) ps.push([i, i + 1]);
    if (seatCount >= 3 && seatCount % 2 === 1) ps.push([seatCount - 1, 0]);
    return ps;
  }, [seatCount]);
  const [activePair, setActivePair] = useState(-1);
  const last = useRef(-2);
  useFrame(({ clock }) => {
    let next = -1;
    if (pairs.length && !reducedMotion) {
      const t = clock.elapsedTime + seed * 2.17;
      const period = 11;
      const idx = Math.floor(t / period) % pairs.length;
      if ((t % period) / period > 0.55) next = idx;
    }
    if (next !== last.current) {
      last.current = next;
      setActivePair(next);
    }
  });
  return { pairs, activePair };
}

function pairLean(seats, index, partnerIndex) {
  if (index === partnerIndex || !seats[index] || !seats[partnerIndex]) return 0;
  const dx = seats[partnerIndex].seat[0] - seats[index].seat[0];
  return clamp(dx * 0.22, -0.42, 0.42);
}

function pairMidpoint(seats, pair) {
  const a = seats[pair[0]].seat;
  const b = seats[pair[1]].seat;
  return [(a[0] + b[0]) / 2, 2.85, (a[1] + b[1]) / 2];
}

/* â”€â”€ Floating chat bubble shown while two instructors talk â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

function useChatTexture() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 168;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(248, 250, 252, 0.96)';
    roundRect(ctx, 10, 10, 236, 112, 36);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(92, 118);
    ctx.lineTo(126, 158);
    ctx.lineTo(142, 118);
    ctx.closePath();
    ctx.fill();
    ['#94a3b8', '#64748b', '#475569'].forEach((color, i) => {
      ctx.beginPath();
      ctx.arc(84 + i * 44, 66, 15, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    });
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }, []);
}

function ChatBubble({ position, visible, scale = 1 }) {
  const tex = useChatTexture();
  const ref = useRef();
  const k = useRef(0);
  useEffect(() => () => tex.dispose(), [tex]);
  useFrame(({ clock }, delta) => {
    if (!ref.current) return;
    k.current = THREE.MathUtils.damp(k.current, visible ? 1 : 0, 7, delta);
    const s = scale * (0.55 + 0.45 * k.current);
    ref.current.scale.set(1.05 * s, 0.69 * s, 1);
    ref.current.material.opacity = k.current * 0.96;
    ref.current.position.y = position[1] + Math.sin(clock.elapsedTime * 2.1) * 0.05;
  });
  return (
    <sprite ref={ref} position={position} renderOrder={21} raycast={NO_RAYCAST}>
      <spriteMaterial map={tex} transparent depthTest={false} depthWrite={false} toneMapped={false} opacity={0} />
    </sprite>
  );
}

/** Office Guide — a non-agent host at the main gate. Gold-tinted GLB model. */
function useGuideModel() {
  const { scene, animations } = useGLTF(`${ASSETS}/characters/ch-qa.glb`);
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
    });
    for (const hair of hairs) hair.visible = !defaultHair || hair.name === `hair_${defaultHair}`;
    return clone;
  }, [scene]);
  return { model, animations };
}

function OrbitGuideGlb({ position, rotationY = Math.PI, onPick, allowClick, onHover, onHoverOut }) {
  const { model, animations } = useGuideModel();
  const ref = useRef();
  const { actions } = useAnimations(animations, ref);
  useEffect(() => {
    if (!actions) return undefined;
    const a = actions.wave || actions.idle;
    if (!a) return undefined;
    a.reset().fadeIn(0.2).play();
    return () => { a.fadeOut(0.2); };
  }, [actions]);
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <primitive object={model} ref={ref} />
      <mesh
        position={[0, 1.05, 0]}
        onClick={(e) => { e.stopPropagation(); if (allowClick()) onPick('guide'); }}
        onPointerOver={(e) => { e.stopPropagation(); onHover({ title: 'Office Guide', sub: 'Front gate host · click to walk the office' }, e); }}
        onPointerOut={(e) => { e.stopPropagation(); onHoverOut(); }}
      >
        <boxGeometry args={[1.1, 2.25, 1.1]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
      <SpriteLabel
        title="Office Guide"
        subtitle="Front gate · click to walk"
        accent="#fbbf24"
        dot
        position={[0, 2.35, 0]}
        width={2.45}
      />
    </group>
  );
}

function procGuideGate(floors) {
  const f1 = (floors || []).find((f) => f.number === 1) || (floors || [])[0];
  const n = f1?.rooms?.length || 0;
  const compact = n > 0 && n <= 3;
  const frontZ = compact ? RD / 2 + 2.0 + 0.16 : PROC_D / 2;
  return { x: 0, y: compact ? 0 : 0, z: frontZ + (compact ? 1.6 : 3.0) };
}

function OrbitGuideProc({ floors, selectedFloor, view, handlers, onPick }) {
  if (!floors?.length) return null;
  const visible = view === 'company' || (view === 'floor' && selectedFloor === 1);
  if (!visible) return null;
  const gate = procGuideGate(floors);
  return (
    <OrbitGuideGlb
      position={[gate.x, gate.y, gate.z]}
      rotationY={Math.PI}
      onPick={onPick}
      allowClick={handlers.allowClick}
      onHover={handlers.onHover}
      onHoverOut={handlers.onHoverOut}
    />
  );
}

/** A real animated GLB instructor seated at a desk. */
function AgentAvatar({
  agent, position, rotationY = 0, showLabel = true, reducedMotion,
  onPick, allowClick, onHover, onHoverOut, labelWidth = 2.15, mood = 'work', lean = 0,
}) {
  const { scene, animations } = useGLTF(`${ASSETS}/characters/${avatarFor(agent.agentId)}.glb`);
  const model = useMemo(() => {
    const clone = cloneSkinned(scene);
    const hairs = [];
    let defaultHair = null;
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
      }
    });
    for (const hair of hairs) hair.visible = !defaultHair || hair.name === `hair_${defaultHair}`;
    return clone;
  }, [scene]);
  const ref = useRef();
  const inner = useRef();
  const { actions, mixer } = useAnimations(animations, ref);

  useEffect(() => {
    if (!mixer) return undefined;
    mixer.timeScale = reducedMotion ? 0 : 1;
    return undefined;
  }, [mixer, reducedMotion]);

  const wanted = mood === 'talk' ? 'talk' : clipFor(agent.state, avatarSeed(agent.agentId));

  useEffect(() => {
    if (!actions) return undefined;
    const action = actions[wanted] || actions.idle || actions.sit;
    if (!action) return undefined;
    action.reset();
    if (wanted === 'surprised') {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
    }
    action.fadeIn(0.3).play();
    let timer = null;
    let alive = true;
    if (wanted === 'surprised' && actions.sit) {
      timer = setTimeout(() => {
        if (!alive) return;
        action?.fadeOut?.(0.3);
        actions?.sit?.reset?.().fadeIn(0.3).play();
      }, 1200);
    }
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      action?.fadeOut?.(0.25);
    };
  }, [actions, wanted, reducedMotion]);

  useFrame((_, delta) => {
    if (inner.current) {
      inner.current.rotation.y = THREE.MathUtils.damp(
        inner.current.rotation.y,
        reducedMotion ? 0 : lean,
        6,
        delta,
      );
    }
  });

  const accent = agentAccent(agent.state);
  const stateText = agent.currentTask || STATE_LABELS[agent.state] || agent.state;
  const hoverText = {
    title: agent.name,
    sub: `${STATE_LABELS[agent.state] || agent.state} · ${agent.subject}${agent.currentTask ? ` · ${agent.currentTask}` : ''}`,
  };

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <group ref={inner}>
        <primitive object={model} ref={ref} />
      </group>
      <mesh
        position={[0, 1.05, 0]}
        onClick={(e) => { e.stopPropagation(); if (!allowClick || allowClick()) onPick(agent.agentId, e); }}
        onPointerOver={(e) => { e.stopPropagation(); onHover(hoverText, e); }}
        onPointerOut={(e) => { e.stopPropagation(); onHoverOut(); }}
      >
        <boxGeometry args={[1.05, 2.2, 1.05]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
      <SpriteLabel
        title={agent.name}
        subtitle={stateText}
        accent={accent}
        dot
        position={[0, 2.32, 0]}
        width={labelWidth}
        visible={showLabel}
        interior
      />
    </group>
  );
}

let SHARED_SCREEN_TEX = null;
function getMonitorScreenTexture() {
  if (SHARED_SCREEN_TEX || typeof document === 'undefined') return SHARED_SCREEN_TEX;
  const W = 256;
  const H = 144;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  // Dark IDE / dashboard UI
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, W, H);
  // Top window bar
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, W, 16);
  ['#f87171', '#fbbf24', '#34d399'].forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(10 + i * 10, 8, 2.8, 0, Math.PI * 2);
    ctx.fill();
  });
  // Sidebar
  ctx.fillStyle = '#162033';
  ctx.fillRect(0, 16, 46, H - 16);
  for (let i = 0; i < 5; i += 1) {
    ctx.fillStyle = i === 1 ? '#6366f1' : '#334155';
    ctx.fillRect(8, 26 + i * 16, 30, 6);
  }
  // Code / lesson lines
  const colors = ['#93c5fd', '#c4b5fd', '#6ee7b7', '#cbd5e1', '#fde68a', '#94a3b8'];
  for (let r = 0; r < 7; r += 1) {
    ctx.fillStyle = colors[r % colors.length];
    const indent = (r % 3) * 10;
    const width = 42 + ((r * 37) % 74);
    ctx.fillRect(58 + indent, 28 + r * 11, width, 4);
  }
  // Mini chart card
  ctx.fillStyle = '#162033';
  ctx.fillRect(58, 108, 186, 26);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  [126, 120, 123, 115, 118, 112, 114].forEach((y, i) => {
    const x = 66 + i * 28;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  SHARED_SCREEN_TEX = tex;
  return tex;
}

export function Monitor({ position, scale = 1, state = 'idle' }) {
  const screenTex = useMemo(() => getMonitorScreenTexture(), []);
  const glowColor = STATE_COLORS[state] || '#60a5fa';
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.16, 0]} castShadow>
        <boxGeometry args={[0.07, 0.26, 0.07]} />
        <meshStandardMaterial color="#1c2434" roughness={0.45} metalness={0.5} />
      </mesh>
      <mesh position={[0, 0.34, 0]} castShadow>
        <boxGeometry args={[0.14, 0.035, 0.18]} />
        <meshStandardMaterial color="#1c2434" roughness={0.45} metalness={0.5} />
      </mesh>
      <mesh position={[0, 0.43, 0]} rotation={[0.08, 0, 0]} castShadow>
        <boxGeometry args={[0.6, 0.35, 0.032]} />
        <meshStandardMaterial color="#0f172a" roughness={0.35} metalness={0.45} />
      </mesh>
      <mesh position={[0, 0.43, 0.02]} rotation={[0.08, 0, 0]}>
        <planeGeometry args={[0.54, 0.29]} />
        <meshStandardMaterial
          map={screenTex}
          color="#e2e8f0"
          emissive={state === 'error' ? '#7f1d1d' : state === 'working' ? '#1e3a5f' : '#172554'}
          emissiveIntensity={0.65}
          roughness={0.28}
        />
      </mesh>
      {/* Subtle state indicator strip under the bezel */}
      <mesh position={[0, 0.265, 0.02]}>
        <boxGeometry args={[0.38, 0.018, 0.012]} />
        <meshStandardMaterial color={glowColor} emissive={glowColor} emissiveIntensity={1.4} roughness={0.3} />
      </mesh>
    </group>
  );
}

/** Seats generated inside a room rectangle, with cubicle partitions. */
function layoutDesks(x0, x1, z0, z1, n) {
  if (!n) return { cols: 0, rows: 0, scale: 1, seats: [], partitions: [] };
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
  const scale = clamp(score, 0.58, 1.05);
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
    const panelW = Math.min(occupied * px - 0.14, occupied * 1.9 + 0.14);
    partitions.push({
      x: gx0 + (occupied * px) / 2,
      z: gz0 + r * pz + 0.02,
      w: panelW,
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
  return { cols, rows, scale, seats, partitions };
}

export function PartitionPanel({ p, elev = 0, selected = false }) {
  return (
    <group position={[p.x, elev + p.h / 2, p.z]}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[p.w, p.h, p.d]} />
        <meshStandardMaterial color={selected ? '#dfe6f5' : '#d7dde8'} roughness={0.95} />
      </mesh>
      <mesh position={[0, p.h / 2 + 0.025, 0]}>
        <boxGeometry args={[p.w + 0.02, 0.05, p.d + 0.03]} />
        <meshStandardMaterial color="#8d6e4f" roughness={0.7} />
      </mesh>
    </group>
  );
}

function DeskUnit({ seat, elev = 0, showLabel, reducedMotion, selected, onPick, allowClick, onHover, onHoverOut, labelWidth = 2.15, mood = 'work', lean = 0 }) {
  const { agent } = seat;
  const [dx, dz] = seat.desk;
  const [sx, sz, rot] = seat.seat;
  const s = seat.scale ?? 1;
  return (
    <group>
      <Prop url={`${ASSETS}/furniture/desk.glb`} position={[dx, elev, dz]} rotation={[0, 0, 0]} scale={s} />
      <Monitor position={[dx, elev + 0.78 * s, dz - 0.1 * s]} scale={s} state={agent?.state} />
      {/* Desk status puck showing live agent state at a glance */}
      <mesh position={[dx + 0.46 * s, elev + 0.77 * s, dz + 0.12 * s]}>
        <cylinderGeometry args={[0.055 * s, 0.065 * s, 0.03 * s, 16]} />
        <meshStandardMaterial
          color={agentAccent(agent?.state)}
          emissive={agentAccent(agent?.state)}
          emissiveIntensity={agent?.state === 'working' || agent?.state === 'error' ? 1.6 : 0.7}
          roughness={0.3}
        />
      </mesh>
      <Prop url={`${ASSETS}/furniture/chair.glb`} position={[sx, elev, sz]} rotation={[0, (rot * Math.PI) / 180, 0]} scale={s} />
      <AgentAvatar
        agent={agent}
        position={[sx, elev, sz]}
        rotationY={(rot * Math.PI) / 180}
        showLabel={showLabel}
        reducedMotion={reducedMotion}
        onPick={onPick}
        allowClick={allowClick}
        onHover={onHover}
        onHoverOut={onHoverOut}
        selected={selected}
        labelWidth={labelWidth}
        mood={mood}
        lean={lean}
      />
    </group>
  );
}

/* â”€â”€ Shared grounds â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

/* â”€â”€ Real building shell mode (single floor, up to 25 agents) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

export function mapRealRooms(layout, serverRooms) {
  const center = layout.center || [15.5, 0, -11.6];
  const teamRooms = layout.rooms.filter((r) => r.team).sort((a, b) => a.teamRank - b.teamRank);
  const capacity = (r) => {
    const W = r.bounds.x1 - r.bounds.x0 - 1.3;
    const D = r.bounds.z1 - r.bounds.z0 - 1.3;
    return Math.max(1, Math.floor(W / 1.32) * Math.floor(D / 1.5));
  };
  const used = new Set();
  const mapped = [];
  for (const serverRoom of serverRooms) {
    const n = serverRoom.desks.length;
    const free = teamRooms.filter((r) => !used.has(r.id));
    if (!free.length) return null;
    const fit = free.filter((r) => capacity(r) >= n);
    // Never cram a room past its comfortable layout — fall back to the
    // procedural office instead of dropping or squashing agents.
    if (!fit.length) return null;
    const physical = fit[0];
    used.add(physical.id);
    const b = physical.bounds;
    const pb = {
      x0: b.x0 - center[0],
      x1: b.x1 - center[0],
      z0: b.z0 - center[2],
      z1: b.z1 - center[2],
    };
    const usable = { x0: pb.x0 + 0.62, x1: pb.x1 - 0.62, z0: pb.z0 + 0.62, z1: pb.z1 - 0.62 };
    const grid = layoutDesks(usable.x0, usable.x1, usable.z0, usable.z1, n);
    const seats = serverRoom.desks.map((agent, i) => ({
      agent,
      desk: grid.seats[i].desk,
      seat: grid.seats[i].seat,
      scale: grid.scale,
    }));
    mapped.push({
      serverRoom,
      physical,
      bounds: pb,
      seats,
      partitions: grid.partitions,
      accent: roomAccent(serverRoom.desks),
    });
  }
  return { mapped, used, center };
}

function StudioNook({ room, center, kind = 'work' }) {
  const { bounds } = room;
  const cx = (bounds.x0 + bounds.x1) / 2 - center[0];
  const cz = (bounds.z0 + bounds.z1) / 2 - center[2];
  const w = bounds.x1 - bounds.x0;
  const d = bounds.z1 - bounds.z0;
  const backZ = bounds.z0 - center[2] + 0.15;
  if (kind === 'lounge') {
    return (
      <group>
        <Prop url={`${ASSETS}/furniture/sofa.glb`} position={[cx, 0, cz - 0.9]} />
        <Prop url={`${ASSETS}/furniture/coffee_table.glb`} position={[cx, 0, cz + 0.35]} />
        <Prop url={`${ASSETS}/furniture/bookshelf.glb`} position={[cx - w / 2 + 0.5, 0, cz - 0.2]} rotation={[0, Math.PI / 2, 0]} />
        <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={[cx + w / 2 - 0.7, 0, cz + d / 2 - 0.7]} scale={0.9} />
        <Prop url={`${ASSETS}/furniture/wall_display.glb`} position={[cx, 1.1, backZ]} />
      </group>
    );
  }
  return (
    <group>
      <Prop url={`${ASSETS}/furniture/work_table.glb`} position={[cx, 0, cz - 0.2]} />
      <Prop url={`${ASSETS}/furniture/chair.glb`} position={[cx - 0.75, 0, cz + 0.95]} rotation={[0, Math.PI, 0]} />
      <Prop url={`${ASSETS}/furniture/chair.glb`} position={[cx + 0.75, 0, cz + 0.95]} rotation={[0, Math.PI, 0]} />
      <Prop url={`${ASSETS}/furniture/bookshelf.glb`} position={[cx - w / 2 + 0.5, 0, cz - 0.1]} rotation={[0, Math.PI / 2, 0]} />
      <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={[cx + w / 2 - 0.7, 0, cz - d / 2 + 0.75]} scale={0.9} />
      <Prop url={`${ASSETS}/furniture/whiteboard.glb`} position={[cx, 0.55, backZ]} />
    </group>
  );
}

function ServerRacks({ center }) {
  const C = (x, z) => [x - center[0], 0, z - center[2]];
  return (
    <group>
      {[25.55, 26.3, 27.05,27.8].map((x, i) => (
        <group key={x} position={C(x, -23.35)}>
          <mesh position={[0, 0.95, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.62, 1.9, 0.92]} />
            <meshStandardMaterial color="#1e2938" roughness={0.6} metalness={0.35} />
          </mesh>
          {[0.5, 0.78, 1.06, 1.34, 1.62].map((y, j) => (
            <mesh key={j} position={[0, y, 0.47]}>
              <boxGeometry args={[0.4, 0.045, 0.012]} />
              <meshStandardMaterial
                color={(i + j) % 3 === 0 ? '#fbbf24' : (i + j) % 2 ? '#38bdf8' : '#34d399'}
                emissive={(i + j) % 3 === 0 ? '#fbbf24' : (i + j) % 2 ? '#38bdf8' : '#34d399'}
                emissiveIntensity={1.1}
                roughness={0.4}
              />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

function StorageCrates({ center }) {
  const C = (x, z) => [x - center[0], 0, z - center[2]];
  const crates = [
    [30.1, -23.2, 1.5, 1.05, 1.1, '#a8845f'],
    [30.35, -23.1, 1.05, 0.85, 1.0, '#b89a72'],
    [31.15, -22.9, 1.05, 0.9, 1.0, '#8f7658'],
    [30.1, -22.0, 1.25, 0.85, 1.0, '#b08f68'],
    [31.05, -21.9, 0.95, 0.7, 0.95, '#9c8060'],
  ];
  return (
    <group>
      {crates.map(([x, z, w, h, d2, color], i) => (
        <mesh key={i} position={[C(x, z)[0], h / 2, C(x, z)[2]]} castShadow receiveShadow>
          <boxGeometry args={[w, h, d2]} />
          <meshStandardMaterial color={color} roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[C(29.35, -21.0)[0], 0.9, C(29.35, -21.0)[2]]} castShadow receiveShadow>
        <boxGeometry args={[0.5, 1.8, 1.5]} />
        <meshStandardMaterial color="#4b5563" roughness={0.7} metalness={0.3} />
      </mesh>
    </group>
  );
}

function RealDecor({ layout, usedIds, handlers, onCabin, onBrain, pending, view }) {
  const center = layout.center || [15.5, 0, -11.6];
  const C = (x, z) => [x - center[0], 0, z - center[2]];
  const byId = useMemo(() => new Map(layout.rooms.map((r) => [r.id, r])), [layout]);
  const seatsFor = (id) => (byId.get(id)?.seats || []).map(([x, z, rot]) => ({
    position: C(x, z),
    rotation: [0, (rot * Math.PI) / 180, 0],
  }));
  const roomUsed = (id) => usedIds.has(id);
  // Interior feature labels sit behind the facade brand board from the high
  // overview cameras; only show them when a room is in focus.
  const showFeatureLabels = view === 'room';

  return (
    <group>
      {/* Reception + Shared Brain + Command cabin */}
      {!roomUsed('L1-LOBBY') && (
        <group>
          <Prop url={`${ASSETS}/furniture/reception_desk.glb`} position={C(14, -5.5)} />
          <Prop url={`${ASSETS}/furniture/directory_sign.glb`} position={[C(11, -7.86)[0], 0.75, C(11, -7.86)[2]]} />
          <Prop url={`${ASSETS}/furniture/sofa.glb`} position={C(10.6, -2.2)} rotation={[0, 0.25, 0]} />
          <Prop url={`${ASSETS}/furniture/coffee_table.glb`} position={C(10.6, -3.4)} />
          <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(9.0, -7.1)} />
          <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(19.1, -7.1)} />
          <Prop url={`${ASSETS}/furniture/plant_small.glb`} position={C(8.7, -0.8)} />
          <group
            position={[C(16.4, -2.9)[0], 1.25, C(16.4, -2.9)[2]]}
            onClick={(e) => { e.stopPropagation(); if (handlers.allowClick()) onBrain(); }}
            onPointerOver={(e) => { e.stopPropagation(); handlers.onHover({ title: 'Shared Brain', sub: 'Work assignment hub · click to open' }, e); }}
            onPointerOut={(e) => { e.stopPropagation(); handlers.onHoverOut(); }}
          >
            <BrainCore />
            <mesh position={[0, -1.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.68, 0.76, 40]} />
              <meshBasicMaterial color="#a5b4fc" transparent opacity={0.65} side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, 0, 0]}>
              <sphereGeometry args={[0.75, 12, 12]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
            </mesh>
            <SpriteLabel title="Shared Brain" subtitle="Work assignment" accent="#818cf8" position={[0, 1.2, 0]} width={2.3} visible={showFeatureLabels} interior />
          </group>
          <group
            position={C(18.1, -5.4)}
            onClick={(e) => { e.stopPropagation(); if (handlers.allowClick()) onCabin(); }}
            onPointerOver={(e) => { e.stopPropagation(); handlers.onHover({ title: 'Command cabin', sub: pending > 0 ? `${pending} awaiting approval · click to review` : 'Approvals desk · click to open' }, e); }}
            onPointerOut={(e) => { e.stopPropagation(); handlers.onHoverOut(); }}
          >
            <Prop url={`${ASSETS}/furniture/desk_exec.glb`} position={[0, 0, 0]} />
            <Prop url={`${ASSETS}/furniture/chair.glb`} position={[0, 0, 0.85]} rotation={[0, Math.PI, 0]} />
            {pending > 0 && (
              <mesh position={[1.15, 1.35, -0.1]}>
                <sphereGeometry args={[0.12, 14, 14]} />
                <meshStandardMaterial color="#f87171" emissive="#f87171" emissiveIntensity={1.4} />
              </mesh>
            )}
            <mesh position={[0, 1.1, 0]}>
              <boxGeometry args={[2.4, 2.4, 1.6]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
            </mesh>
            <SpriteLabel title="Command cabin" subtitle={pending > 0 ? `${pending} awaiting approval` : 'Approvals'} accent="#f472b6" position={[0, 2.1, 0]} width={2.4} visible={showFeatureLabels} interior />
          </group>
        </group>
      )}

      {/* Board room */}
      {!roomUsed('L1-MEET') && (
        <group>
          <Prop url={`${ASSETS}/furniture/meeting_table.glb`} position={C(4, -4)} />
          {seatsFor('L1-MEET').map((s, i) => (
            <Prop key={i} url={`${ASSETS}/furniture/chair.glb`} position={s.position} rotation={s.rotation} />
          ))}
          <Prop url={`${ASSETS}/furniture/wall_display.glb`} position={[C(4, -7.84)[0], 1.15, C(4, -7.84)[2]]} />
          <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(0.7, -0.7)} />
          <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(7.3, -0.7)} />
        </group>
      )}

      {/* Discussion room */}
      {!roomUsed('L1-DISC') && (
        <group>
          <Prop url={`${ASSETS}/furniture/sofa.glb`} position={C(1.1, -13.5)} rotation={[0, Math.PI / 2, 0]} />
          <Prop url={`${ASSETS}/furniture/sofa.glb`} position={C(4.9, -13.5)} rotation={[0, -Math.PI / 2, 0]} />
          <Prop url={`${ASSETS}/furniture/coffee_table.glb`} position={C(3, -13.5)} />
          <Prop url={`${ASSETS}/furniture/bookshelf.glb`} position={C(3, -16.0)} />
          <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(5.35, -15.9)} />
          <Prop url={`${ASSETS}/furniture/wall_display.glb`} position={[C(3, -10.6)[0], 1.15, C(3, -10.6)[2]]} rotation={[0, Math.PI, 0]} />
        </group>
      )}

      {/* Director suite when unused */}
      {!roomUsed('L1-CEO') && (
        <group>
          <Prop url={`${ASSETS}/furniture/desk_exec.glb`} position={C(3.5, -22.3)} />
          <Prop url={`${ASSETS}/furniture/chair.glb`} position={C(3.5, -21.45)} rotation={[0, Math.PI, 0]} />
          <Prop url={`${ASSETS}/furniture/bookshelf.glb`} position={C(0.6, -20.2)} rotation={[0, Math.PI / 2, 0]} />
          <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(6.3, -23.4)} />
          <Prop url={`${ASSETS}/furniture/wall_display.glb`} position={[C(3.5, -23.84)[0], 1.2, C(3.5, -23.84)[2]]} />
        </group>
      )}

      {/* Gallery lounge when unused */}
      {!roomUsed('L1-GALLERY') && (
        <group>
          <Prop url={`${ASSETS}/furniture/sofa.glb`} position={C(23, -2.3)} rotation={[0, Math.PI, 0]} />
          <Prop url={`${ASSETS}/furniture/coffee_table.glb`} position={C(23, -3.6)} />
          <Prop url={`${ASSETS}/furniture/bookshelf.glb`} position={C(25.5, -5.6)} rotation={[0, -Math.PI / 2, 0]} />
          <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(20.6, -0.8)} />
          <Prop url={`${ASSETS}/furniture/wall_display.glb`} position={[C(23, -0.16)[0], 1.15, C(23, -0.16)[2]]} rotation={[0, Math.PI, 0]} />
        </group>
      )}

      {/* Innovation lab when unused */}
      {!roomUsed('L1-LAB') && (
        <group>
          <Prop url={`${ASSETS}/furniture/work_table.glb`} position={C(29, -14.2)} />
          <Prop url={`${ASSETS}/furniture/work_table.glb`} position={C(29, -12.2)} />
          <Prop url={`${ASSETS}/furniture/stool.glb`} position={C(27.6, -14.2)} />
          <Prop url={`${ASSETS}/furniture/stool.glb`} position={C(30.4, -14.2)} />
          <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(31.2, -10.9)} />
          <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(26.8, -16.0)} />
        </group>
      )}

      {/* Pantry */}
      <Prop url={`${ASSETS}/furniture/high_table.glb`} position={C(27.8, -2.2)} />
      <Prop url={`${ASSETS}/furniture/stool.glb`} position={C(27.8, -3.2)} />
      <Prop url={`${ASSETS}/furniture/stool.glb`} position={C(27.8, -1.2)} />
      <Prop url={`${ASSETS}/furniture/plant_small.glb`} position={C(26.6, -0.7)} />

      {/* Studio nooks in unmapped department rooms */}
      {!roomUsed('L1-IMPL') && byId.get('L1-IMPL') && <StudioNook room={byId.get('L1-IMPL')} center={center} />}
      {!roomUsed('L1-HUGO') && byId.get('L1-HUGO') && <StudioNook room={byId.get('L1-HUGO')} center={center} />}
      {!roomUsed('L1-NOVA') && byId.get('L1-NOVA') && <StudioNook room={byId.get('L1-NOVA')} center={center} />}
      {!roomUsed('L1-KEVIN') && byId.get('L1-KEVIN') && <StudioNook room={byId.get('L1-KEVIN')} center={center} />}
      {!roomUsed('L1-BRUNO') && byId.get('L1-BRUNO') && <StudioNook room={byId.get('L1-BRUNO')} center={center} kind="lounge" />}

      {/* Server room + storage */}
      {!roomUsed('L1-SERVER') && <ServerRacks center={center} />}
      {!roomUsed('L1-STORE') && <StorageCrates center={center} />}

      {/* Corridor greenery */}
      <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(1.0, -17.5)} />
      <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(31.0, -17.5)} />
      <Prop url={`${ASSETS}/furniture/plant_small.glb`} position={C(21.0, -9.2)} />
      <Prop url={`${ASSETS}/furniture/plant_small.glb`} position={C(11.0, -9.2)} />
      <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={C(15.2, -9.2)} />
    </group>
  );
}

export function BrainCore() {
  const ref = useRef();
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.rotation.y = clock.elapsedTime * 0.55;
    ref.current.rotation.x = Math.sin(clock.elapsedTime * 0.7) * 0.16;
  });
  return (
    <mesh ref={ref} castShadow>
      <icosahedronGeometry args={[0.42, 1]} />
      <meshStandardMaterial color="#7c6cf6" emissive="#7c6cf6" emissiveIntensity={0.95} metalness={0.35} roughness={0.2} />
    </mesh>
  );
}

function RealRoom({
  serverRoom, bounds, seats, partitions, accent, selected, hovered, rh,
  view, floorLabels, reducedMotion, onAgent, handlers,
}) {
  const { pairs, activePair } = useTalkCycle(seats.length, reducedMotion, avatarSeed(serverRoom.id));
  const cx = (bounds.x0 + bounds.x1) / 2;
  const cz = (bounds.z0 + bounds.z1) / 2;
  const w = bounds.x1 - bounds.x0;
  const d = bounds.z1 - bounds.z0;
  const talking = new Set(activePair >= 0 && pairs[activePair] ? pairs[activePair] : []);
  return (
    <group {...rh}>
      <mesh position={[cx, 0.032, cz]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w - 0.24, d - 0.24]} />
        <meshBasicMaterial color={accent} transparent opacity={selected ? 0.16 : hovered ? 0.1 : 0} depthWrite={false} />
      </mesh>
      <mesh position={[cx, 0.05, cz]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w - 0.24, d - 0.24]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
      {partitions.map((p, i) => (
        <PartitionPanel key={i} p={p} selected={selected} />
      ))}
      <Prop url={`${ASSETS}/furniture/whiteboard.glb`} position={[cx, 0.55, bounds.z0 + 0.13]} />
      <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={[bounds.x1 - 0.48, 0, bounds.z0 + 0.45]} scale={0.9} />
      {w > 6.6 && <Prop url={`${ASSETS}/furniture/plant_small.glb`} position={[bounds.x0 + 0.5, 0, bounds.z1 - 0.5]} />}
      {seats.length <= 2 && w >= 7.4 && (
        <group>
          <Prop url={`${ASSETS}/furniture/sofa.glb`} position={[bounds.x1 - 1.15, 0, cz - 0.5]} rotation={[0, -Math.PI / 2, 0]} />
          <Prop url={`${ASSETS}/furniture/coffee_table.glb`} position={[bounds.x1 - 2.6, 0, cz - 0.5]} />
        </group>
      )}
      {seats.map((seat, i) => (
        <DeskUnit
          key={seat.agent.agentId}
          seat={seat}
          elev={0}
          showLabel={selected ? seats.length <= 8 : floorLabels && seats.length <= 2}
          reducedMotion={reducedMotion}
          selected={selected}
          labelWidth={floorLabels ? 2.8 : 2.0}
          onPick={onAgent}
          allowClick={handlers.allowClick}
          onHover={handlers.onHover}
          onHoverOut={handlers.onHoverOut}
          mood={talking.has(i) ? 'talk' : 'work'}
          lean={talking.has(i) && activePair >= 0 && pairs[activePair]
            ? pairLean(seats, i, pairs[activePair][pairs[activePair][0] === i ? 1 : 0])
            : 0}
        />
      ))}
      {activePair >= 0 && pairs[activePair] ? (
        <ChatBubble position={pairMidpoint(seats, pairs[activePair])} visible scale={0.92} />
      ) : null}
      <SpriteLabel
        title={serverRoom.name}
        subtitle={roomSubtitle(serverRoom.desks)}
        accent={accent}
        position={[cx, 3.35, cz]}
        width={clamp(w * 0.62, 2.8, 4.4)}
        visible={view === 'floor'}
        interior
      />
    </group>
  );
}

/* Blank compartments (unused team rooms + amenities) remain visitable. */
const CORRIDOR_IDS = new Set(['L1-CORR', 'L1-NCORR']);

function PhysicalRooms({ layout, usedIds, selectedId, handlers, onRoom, view }) {
  const center = layout.center || [15.5, 0, -11.6];
  const C = (x, z) => [x - center[0], 0, z - center[2]];
  const [hoverId, setHoverId] = useState(null);
  const visits = layout.rooms.filter((r) => !usedIds.has(r.id) && !CORRIDOR_IDS.has(r.id));
  return (
    <group>
      {visits.map((room) => {
        const b = room.bounds;
        const cx = (b.x0 + b.x1) / 2 - center[0];
        const cz = (b.z0 + b.z1) / 2 - center[2];
        const w = b.x1 - b.x0;
        const d = b.z1 - b.z0;
        const selected = selectedId === room.id;
        const hovered = hoverId === room.id;
        return (
          <group
            key={room.id}
            onClick={(e) => {
              e.stopPropagation();
              if (handlers.allowClick()) onRoom({ id: room.id, name: room.name, desks: [], physical: true });
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHoverId(room.id);
              handlers.onHover({ title: room.name, sub: 'Shared space · click to visit' }, e);
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              setHoverId((cur) => (cur === room.id ? null : cur));
              handlers.onHoverOut();
            }}
          >
            <mesh position={[cx, 0.032, cz]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[w - 0.24, d - 0.24]} />
              <meshBasicMaterial color="#8ea2c0" transparent opacity={selected ? 0.16 : hovered ? 0.1 : 0} depthWrite={false} />
            </mesh>
            <mesh position={[cx, 1.35, cz]}>
              <boxGeometry args={[w - 0.1, 2.7, d - 0.1]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
            </mesh>
            <SpriteLabel
              title={room.name}
              subtitle="Shared space"
              accent="#8ea2c0"
              position={[cx, 3.35, cz]}
              width={clamp(w * 0.62, 2.8, 4.4)}
              visible={view === 'floor' && room.id !== 'L1-LOBBY'}
              interior
            />
          </group>
        );
      })}
    </group>
  );
}

function RealOffice({ layout, mapping, view, selectedRoomId, selectedPhysicalId, reducedMotion, handlers, onAgent, onRoom, onCabin, onBrain, pending }) {
  const floorLabels = view === 'floor';
  const [hoverId, setHoverId] = useState(null);
  const usedIds = useMemo(() => new Set(mapping.mapped.map((m) => m.physical.id)), [mapping]);

  const makeRoomHandlers = (serverRoom) => ({
    onClick: (e) => {
      e.stopPropagation();
      if (!handlers.allowClick()) return;
      onRoom(serverRoom);
    },
    onPointerOver: (e) => {
      e.stopPropagation();
      setHoverId(serverRoom.id);
      handlers.onHover({ title: serverRoom.name, sub: `${roomSubtitle(serverRoom.desks)} · click to focus` }, e);
    },
    onPointerOut: (e) => {
      e.stopPropagation();
      setHoverId((cur) => (cur === serverRoom.id ? null : cur));
      handlers.onHoverOut();
    },
  });

  return (
    <group>
      <Grounds />
      <ShellBuilding center={layout.center} />
      <BrandBoard position={[0, 4.9, 11.82]} width={7.4} height={3.7} />
      <OrbitGuideGlb
        position={[-1.5, -0.32, 14.1]}
        rotationY={Math.PI}
        onPick={onAgent}
        allowClick={handlers.allowClick}
        onHover={handlers.onHover}
        onHoverOut={handlers.onHoverOut}
      />
      <RealDecor layout={layout} usedIds={usedIds} handlers={handlers} onCabin={onCabin} onBrain={onBrain} pending={pending} view={view} />

      {mapping.mapped.map(({ serverRoom, bounds, seats, partitions, accent }) => (
        <RealRoom
          key={serverRoom.id}
          serverRoom={serverRoom}
          bounds={bounds}
          seats={seats}
          partitions={partitions}
          accent={accent}
          selected={selectedRoomId === serverRoom.id}
          hovered={hoverId === serverRoom.id}
          rh={makeRoomHandlers(serverRoom)}
          view={view}
          floorLabels={floorLabels}
          reducedMotion={reducedMotion}
          onAgent={onAgent}
          handlers={handlers}
        />
      ))}

      <PhysicalRooms
        layout={layout}
        usedIds={usedIds}
        selectedId={selectedPhysicalId}
        handlers={handlers}
        onRoom={onRoom}
        view={view}
      />
    </group>
  );
}

/* â”€â”€ Orbit camera rig with preset transitions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

function presetDistance(preset) {
  return new THREE.Vector3(...preset.position).distanceTo(new THREE.Vector3(...preset.target));
}

function computePreset(mode, view, floor, floorCount, roomBounds, compactCount = 0) {
  if (mode === 'real') {
    if (view === 'room' && roomBounds) {
      const shift = Math.min(2.2, roomBounds.w * 0.22 + 0.35);
      const tx = roomBounds.cx + shift;
      const wantBack = Math.max(4.2, roomBounds.d * 0.62 + 0.5);
      // Front-row rooms may put the camera just outside the glass front, high
      // enough to clear the parapet; never clamp so hard the view goes top-down.
      const maxBack = Math.max(2.4, 2.2 - roomBounds.cz);
      const back = Math.min(wantBack, maxBack);
      const lift = Math.max(0, wantBack - back) * 0.9;
      return {
        target: [tx, 0.55, roomBounds.cz],
        position: [tx + 0.5, 10.6 + lift, roomBounds.cz + back],
      };
    }
    if (view === 'company') {
      return { target: [0.4, 1.4, 0.4], position: [20, 22, 31.5] };
    }
    // Keep the front gate and Office Guide inside the default floor frame.
    return { target: [0.4, 0.35, 1.4], position: [0.5, 22.2, 27.2] };
  }

  const baseY = (Math.max(1, floor) - 1) * FLOOR_H;
  if (view === 'company') {
    const totalH = Math.max(1, floorCount) * FLOOR_H;
    const dist = Math.max(46, totalH * 1.42 + 24);
    const target = [0, totalH * 0.44, 0];
    const dir = new THREE.Vector3(0.48, 0.43, 0.76).normalize().multiplyScalar(dist);
    return {
      target,
      position: [target[0] + dir.x, target[1] + dir.y, target[2] + dir.z],
    };
  }
  if (view === 'room' && roomBounds) {
    const shift = Math.min(2.6, roomBounds.w * 0.22 + 0.35);
    const tx = roomBounds.cx + shift;
    return {
      target: [tx, baseY + 0.5, roomBounds.cz],
      position: [tx + 0.9, baseY + 9.6, roomBounds.cz + 7.4],
    };
  }
  if (compactCount > 0) {
    const slabW = compactCount * RW + (compactCount - 1) * 0.16 + 0.56;
    const k = clamp(slabW / (PROC_W + 0.56), 0.66, 1);
    if (floor >= 2) {
      // Upper compact floors are open-plan and extend into the glazed studio
      // wing (same overall depth as the full non-compact floor).
      return {
        target: [0, baseY + 0.4, 3.6],
        position: [0, baseY + 20.4, 25.6],
      };
    }
    // Leave the entrance corridor and Office Guide in frame.
    return {
      target: [0, baseY + 0.4, 1.8],
      position: [0, baseY + 0.5 + 17.2 * k, 1.8 + 18.6 * k],
    };
  }
  if (floor >= 2) {
    // Larger multi-compartment department floor (up to 16 compartments): frame the whole grid.
    return { target: [0, baseY + 0.4, 0], position: [0, baseY + 34.0, 42.0] };
  }
  // Leave the front gate and Office Guide in frame.
  return { target: [0, baseY + 0.4, 2.0], position: [0, baseY + 21.0, 24.0] };
}

function isEditableTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

const CameraRig = forwardRef(function CameraRig(
  { mode, view, floor, floorCount, roomBounds, compactCount, autoRotate = false, onUserInteract },
  ref,
) {
  const controls = useRef();
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const tween = useRef(null);
  const keysRef = useRef(new Set());
  const fwdRef = useRef(new THREE.Vector3());
  const rightRef = useRef(new THREE.Vector3());
  const moveRef = useRef(new THREE.Vector3());
  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const onUserInteractRef = useRef(onUserInteract);
  onUserInteractRef.current = onUserInteract;

  const preset = useMemo(
    () => computePreset(mode, view, floor, floorCount, roomBounds, compactCount),
    [mode, view, floor, floorCount, roomBounds, compactCount],
  );
  const presetRef = useRef(preset);
  presetRef.current = preset;
  const stateRef = useRef({ mode, view, floor, floorCount, roomBounds, compactCount });
  stateRef.current = { mode, view, floor, floorCount, roomBounds, compactCount };

  const maxDistance = mode === 'real' ? 88 : Math.max(92, floorCount * FLOOR_H * 1.9 + 50);

  const startTween = useCallback(
    (to, duration = 0.75, kind = 'action') => {
      const c = controls.current;
      if (!c) return;
      tween.current = {
        fromPos: camera.position.clone(),
        toPos: new THREE.Vector3(...to.position),
        fromTarget: c.target.clone(),
        toTarget: new THREE.Vector3(...to.target),
        t: 0,
        dur: Math.max(0.12, duration),
        kind,
      };
      c.enabled = false;
    },
    [camera],
  );

  // Only glide the camera when the logical destination changes — a summary poll
  // must never yank the camera away from where the operator moved it.
  const targetKey = `${mode}|${view}|${view === 'floor' ? `${floor}:${compactCount}` : ''}|${view === 'room' ? `${roomBounds?.key || ''}:${compactCount}` : ''}`;
  const targetKeyRef = useRef(null);

  useLayoutEffect(() => {
    const c = controls.current;
    if (!c) return;
    if (targetKeyRef.current === targetKey) return;
    const first = targetKeyRef.current === null;
    targetKeyRef.current = targetKey;
    if (first) {
      camera.position.set(...preset.position);
      c.target.set(...preset.target);
      c.update();
      return;
    }
    startTween(preset, 0.85, 'zone');
  }, [targetKey, preset, camera, startTween]);

  // Any pointer or wheel interaction immediately yields control to the user —
  // never lock out wheel zoom or fight the user during transitions.
  useEffect(() => {
    const el = gl.domElement;
    const interruptAll = () => {
      if (tween.current) {
        tween.current = null;
        if (controls.current) controls.current.enabled = true;
      }
      onUserInteractRef.current?.();
    };
    const onWheel = () => {
      if (tween.current) {
        tween.current = null;
        if (controls.current) controls.current.enabled = true;
      }
    };
    el.addEventListener('pointerdown', interruptAll);
    el.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', interruptAll);
      el.removeEventListener('wheel', onWheel);
    };
  }, [gl]);

  // Smooth keyboard navigation: WASD / Arrow keys to pan, Q/E to orbit, +/- to zoom.
  useEffect(() => {
    const onKeyDown = (e) => {
      if (isEditableTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const code = e.code;
      if (
        code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD'
        || code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight'
        || code === 'KeyQ' || code === 'KeyE'
        || code === 'ShiftLeft' || code === 'ShiftRight'
      ) {
        if (code.startsWith('Arrow')) e.preventDefault();
        keysRef.current.add(code);
        if (tween.current) {
          tween.current = null;
          if (controls.current) controls.current.enabled = true;
        }
      }
    };
    const onKeyUp = (e) => {
      keysRef.current.delete(e.code);
    };
    const onBlur = () => { keysRef.current.clear(); };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useFrame((_, delta) => {
    const c = controls.current;
    if (!c) return;
    const dt = Math.min(delta, 0.05);

    if (tween.current) {
      const tw = tween.current;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const k = easeInOutCubic(tw.t);
      camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
      c.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
      camera.lookAt(c.target);
      if (tw.t >= 1) {
        tween.current = null;
        c.enabled = true;
        c.update();
      }
      return;
    }

    // Apply smooth keyboard panning & orbiting
    const keys = keysRef.current;
    if (keys.size) {
      let forward = 0;
      let strafe = 0;
      let yaw = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1;
      if (keys.has('KeyQ')) yaw += 1;
      if (keys.has('KeyE')) yaw -= 1;

      const dist = camera.position.distanceTo(c.target);
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.1 : 1;

      if (forward || strafe) {
        const speed = clamp(dist * 0.62, 6, 36) * boost * dt;
        const fwd = fwdRef.current;
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
        else fwd.normalize();
        const right = rightRef.current.crossVectors(fwd, upVec).normalize();
        const mv = moveRef.current.set(0, 0, 0);
        mv.addScaledVector(fwd, forward).addScaledVector(right, strafe);
        if (mv.lengthSq() > 0) {
          mv.normalize().multiplyScalar(speed);
          const limit = mode === 'real' ? 38 : 48;
          const nextTx = clamp(c.target.x + mv.x, -limit, limit);
          const nextTz = clamp(c.target.z + mv.z, -limit, limit);
          const dx = nextTx - c.target.x;
          const dz = nextTz - c.target.z;
          c.target.x += dx;
          c.target.z += dz;
          camera.position.x += dx;
          camera.position.z += dz;
        }
      }

      if (yaw) {
        const angle = yaw * 1.35 * boost * dt;
        const offset = camera.position.clone().sub(c.target);
        const sph = new THREE.Spherical().setFromVector3(offset);
        sph.theta += angle;
        offset.setFromSpherical(sph);
        camera.position.copy(c.target).add(offset);
      }
    }

    c.update();
  });

  useImperativeHandle(ref, () => ({
    dolly(factor) {
      const c = controls.current;
      if (!c) return;
      const target = c.target.clone();
      const offset = camera.position.clone().sub(target);
      const dist = clamp(offset.length() * factor, 2.4, maxDistance);
      offset.setLength(dist);
      const next = target.clone().add(offset);
      startTween({ position: next.toArray(), target: target.toArray() }, 0.28);
    },
    rotate(delta) {
      const c = controls.current;
      if (!c) return;
      const target = c.target.clone();
      const offset = camera.position.clone().sub(target);
      const sph = new THREE.Spherical().setFromVector3(offset);
      sph.theta += delta;
      sph.phi = clamp(sph.phi, 0.14, 1.48);
      offset.setFromSpherical(sph);
      const next = target.clone().add(offset);
      startTween({ position: next.toArray(), target: target.toArray() }, 0.42);
    },
    top() {
      const c = controls.current;
      if (!c) return;
      const target = c.target.clone();
      const dist = clamp(camera.position.distanceTo(target), 14, maxDistance * 0.85);
      startTween(
        { position: [target.x, target.y + dist, target.z + 0.04], target: target.toArray() },
        0.48,
      );
    },
    front() {
      const c = controls.current;
      if (!c) return;
      const target = c.target.clone();
      const dist = clamp(camera.position.distanceTo(target), 14, maxDistance * 0.85);
      startTween(
        { position: [target.x, target.y + dist * 0.36, target.z + dist * 0.93], target: target.toArray() },
        0.52,
      );
    },
    iso() {
      const c = controls.current;
      if (!c) return;
      const target = c.target.clone();
      const dist = clamp(camera.position.distanceTo(target), 16, maxDistance * 0.85);
      const dir = new THREE.Vector3(0.62, 0.58, 0.72).normalize().multiplyScalar(dist);
      startTween(
        { position: [target.x + dir.x, target.y + dir.y, target.z + dir.z], target: target.toArray() },
        0.55,
      );
    },
    focusPoint(x, y, z, dist = 10) {
      const target = [x, y, z];
      const d = clamp(dist, 4.5, maxDistance);
      startTween(
        { position: [x + d * 0.38, y + d * 0.68, z + d * 0.68], target },
        0.72,
      );
    },
    reset() {
      startTween(presetRef.current, 0.6);
    },
    company() {
      const st = stateRef.current;
      startTween(
        computePreset(st.mode, 'company', st.floor, st.floorCount, null, st.compactCount),
        0.78,
      );
    },
  }));

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.06}
      autoRotate={autoRotate && !tween.current}
      autoRotateSpeed={0.55}
      enablePan
      enableZoom
      enableRotate
      rotateSpeed={0.68}
      zoomSpeed={0.95}
      panSpeed={0.85}
      screenSpacePanning
      minDistance={2.4}
      maxDistance={maxDistance}
      maxPolarAngle={Math.PI * 0.49}
      minPolarAngle={0.01}
      mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
      touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
    />
  );
});

/* â”€â”€ Procedural multi-floor office (unbounded agents) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

const PROC_W = 3 * RW + 4 * 0.16;
const PROC_D = 2 * RD + 2.6 + 3 * 0.16;

function floorGridMetrics(roomCount = 6, compactCount = 0) {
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

function roomSlot(index, compactCount = 0, totalRooms = 6) {
  if (compactCount > 0) {
    const col = index % compactCount;
    const span = compactCount * RW + (compactCount - 1) * 0.16;
    const x0 = -span / 2 + col * (RW + 0.16);
    return { x0, x1: x0 + RW, z0: -RD / 2, z1: RD / 2, cx: x0 + RW / 2, cz: 0, row: 0, col };
  }
  const m = floorGridMetrics(totalRooms, 0);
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

const COMPACT_ROW_Z = RD / 2 + 1.3;

export const PM = {
  slab: new THREE.MeshStandardMaterial({ color: '#b9ad98', roughness: 0.88 }),
  roof: new THREE.MeshStandardMaterial({ color: '#8d8577', roughness: 0.9 }),
  wall: new THREE.MeshStandardMaterial({ color: '#e4dfd3', roughness: 0.92 }),
  wallDark: new THREE.MeshStandardMaterial({ color: '#cfc8b9', roughness: 0.92 }),
  trim: new THREE.MeshStandardMaterial({ color: '#9b7b56', roughness: 0.72 }),
  corridor: new THREE.MeshStandardMaterial({ color: '#bfc6cf', roughness: 0.86 }),
  corridorLight: new THREE.MeshStandardMaterial({ color: '#f4e4c1', emissive: '#f8d9a0', emissiveIntensity: 0.55, roughness: 0.5 }),
  floors: ['#c8bca7', '#bcc4c0', '#c9bfaf', '#c3c5d0', '#cbc2b3', '#cdc5b7'].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
  ),
  ground: new THREE.MeshStandardMaterial({ color: '#0b1424', roughness: 1 }),
  desk: new THREE.MeshStandardMaterial({ color: '#b5875c', roughness: 0.68 }),
  deskLeg: new THREE.MeshStandardMaterial({ color: '#364152', roughness: 0.6, metalness: 0.15 }),
  monitor: new THREE.MeshStandardMaterial({ color: '#131b2b', roughness: 0.45, metalness: 0.25 }),
  screen: new THREE.MeshStandardMaterial({ color: '#7fb4f5', emissive: '#3b82f6', emissiveIntensity: 0.85, roughness: 0.35 }),
  chair: new THREE.MeshStandardMaterial({ color: '#2d3a4e', roughness: 0.8 }),
  skin: new THREE.MeshStandardMaterial({ color: '#e5bd97', roughness: 0.8 }),
  skins: ['#f0cfae', '#e3b98f', '#cf9c72', '#b47b52', '#8d5b3b'].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.76 }),
  ),
  hair: new THREE.MeshStandardMaterial({ color: '#2a211b', roughness: 0.9 }),
  hairs: ['#241c17', '#3a2a1e', '#4d3826', '#1a1a1c', '#6b4a2f', '#8a6b4a'].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.88 }),
  ),
  bodies: ['#3b6790', '#4f6b7a', '#6b5b8f', '#7a5a4a', '#3d7a6c', '#7c4b5e'].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 }),
  ),
  frame: new THREE.MeshStandardMaterial({ color: '#ddd5c5', roughness: 0.55, metalness: 0.2 }),
  glassA: new THREE.MeshStandardMaterial({ color: '#7fb2d9', roughness: 0.16, metalness: 0.45, emissive: '#ffd7a3', emissiveIntensity: 0.16 }),
  glassB: new THREE.MeshStandardMaterial({ color: '#395e82', roughness: 0.18, metalness: 0.58, emissive: '#6aa3d6', emissiveIntensity: 0.1 }),
  glassC: new THREE.MeshStandardMaterial({ color: '#9cc6e3', roughness: 0.14, metalness: 0.35, emissive: '#ffe3b8', emissiveIntensity: 0.22 }),
  roofUnit: new THREE.MeshStandardMaterial({ color: '#6e7684', roughness: 0.7, metalness: 0.25 }),
  antenna: new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.4, metalness: 0.6 }),
  beacon: new THREE.MeshStandardMaterial({ color: '#f87171', emissive: '#ef4444', emissiveIntensity: 1.6 }),
  rug: new THREE.MeshStandardMaterial({ color: '#6f5f72', roughness: 0.95 }),
};

const ACCENT_MATS = Object.fromEntries(
  Object.entries(STATE_COLORS).map(([state, color]) => [
    state,
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.85, roughness: 0.4 }),
  ]),
);

/* ── Condominium exterior facade ──────────────────────────────────────────
 * Procedural, instanced shell shown at default/company distance. It hides the
 * interior from above with a roof slab, then fades out as the camera zooms in
 * so the rooms are revealed. Every mesh opts out of raycasting so clicks keep
 * reaching the interior characters.
 */
const FACADE_MATS = (() => {
  const mk = (color, opts = {}) => {
    const { base = 1, ...rest } = opts;
    const m = new THREE.MeshStandardMaterial({
      color, roughness: 0.84, metalness: 0.06, transparent: true, opacity: base, ...rest,
    });
    m.userData.baseOpacity = base;
    return m;
  };
  return {
    concrete: mk('#d8d2c6', { roughness: 0.9 }),
    concreteDark: mk('#a6a093', { roughness: 0.92 }),
    glass: mk('#4f7fa6', { roughness: 0.14, metalness: 0.55, base: 0.97, emissive: '#1f344a', emissiveIntensity: 0.4 }),
    rail: mk('#a9d2ea', { roughness: 0.2, metalness: 0.4, base: 0.5 }),
    frame: mk('#333c4a', { roughness: 0.5, metalness: 0.45 }),
    wood: mk('#9a7550', { roughness: 0.74 }),
    roofUnit: mk('#7d8592', { roughness: 0.68, metalness: 0.25 }),
  };
})();

function buildFacadeParts(dims, levels) {
  const { cx, cz, w, d } = dims;
  const parts = { concrete: [], concreteDark: [], glass: [], rail: [], frame: [], wood: [], roofUnit: [] };
  const box = (list, sx, sy, sz, x, y, z) => list.push({ s: [sx, sy, sz], p: [x, y, z] });
  const H = FLOOR_H;
  const totalH = Math.max(1, levels) * H;
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const z0 = cz - d / 2;
  const z1 = cz + d / 2;
  // Podium plinth
  box(parts.concreteDark, w + 0.6, 0.45, d + 0.6, cx, 0.22, cz);
  // Storeys: slab bands, glazing, mullions, balconies
  for (let i = 0; i < levels; i += 1) {
    const y0 = i * H;
    box(parts.concrete, w + 0.3, 0.24, d + 0.3, cx, y0 + 0.12, cz);
    const gh = 2.9;
    const gy = y0 + 0.24 + gh / 2;
    const cols = Math.max(3, Math.round(w / 3.8));
    const bw = w / cols;
    for (let c = 0; c < cols; c += 1) {
      const bx = x0 + (c + 0.5) * bw;
      box(parts.glass, bw - 0.32, gh, 0.12, bx, gy, z1 - 0.06);
      box(parts.glass, bw - 0.32, gh, 0.12, bx, gy, z0 + 0.06);
      if (c > 0) {
        box(parts.frame, 0.16, gh + 0.1, 0.2, x0 + c * bw, gy, z1 + 0.02);
        box(parts.frame, 0.16, gh + 0.1, 0.2, x0 + c * bw, gy, z0 - 0.02);
      }
    }
    const scols = Math.max(2, Math.round(d / 4.4));
    const bd = d / scols;
    for (let c = 0; c < scols; c += 1) {
      const bz = z0 + (c + 0.5) * bd;
      box(parts.glass, 0.12, gh, bd - 0.34, x0 - 0.06, gy, bz);
      box(parts.glass, 0.12, gh, bd - 0.34, x1 + 0.06, gy, bz);
      if (c > 0) {
        box(parts.frame, 0.2, gh + 0.1, 0.16, x0 - 0.02, gy, z0 + c * bd);
        box(parts.frame, 0.2, gh + 0.1, 0.16, x1 + 0.02, gy, z0 + c * bd);
      }
    }
    box(parts.frame, w + 0.04, 0.12, 0.16, cx, y0 + 1.12, z1 + 0.02);
    box(parts.frame, w + 0.04, 0.12, 0.16, cx, y0 + 1.12, z0 - 0.02);
    if (i >= 1) {
      const bal = Math.max(2, Math.min(5, Math.round(w / 7.4)));
      for (let b = 0; b < bal; b += 1) {
        const bx = x0 + ((b + 0.5) / bal) * w;
        const bwid = Math.min(4.4, w / bal - 0.9);
        box(parts.concrete, bwid, 0.16, 1.0, bx, y0 + 0.1, z1 + 0.5);
        box(parts.rail, bwid - 0.1, 1.0, 0.06, bx, y0 + 0.72, z1 + 0.97);
        box(parts.rail, 0.06, 1.0, 0.88, bx - bwid / 2 + 0.05, y0 + 0.72, z1 + 0.53);
        box(parts.rail, 0.06, 1.0, 0.88, bx + bwid / 2 - 0.05, y0 + 0.72, z1 + 0.53);
        box(parts.frame, bwid + 0.04, 0.07, 0.09, bx, y0 + 1.24, z1 + 0.97);
        if (b % 2 === 0) box(parts.wood, bwid * 0.34, 0.34, 0.34, bx - bwid * 0.26, y0 + 0.34, z1 + 0.82);
      }
      if (i % 2 === 1) {
        for (const side of [-1, 1]) {
          const sx = side < 0 ? x0 : x1;
          const bz = cz - side * d * 0.16;
          box(parts.concrete, 1.0, 0.16, 4.2, sx + side * 0.48, y0 + 0.1, bz);
          box(parts.rail, 0.06, 1.0, 4.1, sx + side * 0.96, y0 + 0.72, bz);
          box(parts.rail, 0.9, 1.0, 0.06, sx + side * 0.5, y0 + 0.72, bz - 2.05);
          box(parts.rail, 0.9, 1.0, 0.06, sx + side * 0.5, y0 + 0.72, bz + 2.05);
        }
      }
    }
  }
  // Vertical pilasters (front, back and sides)
  const pil = Math.max(2, Math.round(w / 8));
  for (let p = 0; p <= pil; p += 1) {
    const px = x0 + (p / pil) * w;
    box(parts.concrete, 0.42, totalH + 0.4, 0.34, px, (totalH + 0.4) / 2 + 0.2, z1 + 0.08);
    box(parts.concrete, 0.42, totalH + 0.4, 0.34, px, (totalH + 0.4) / 2 + 0.2, z0 - 0.08);
  }
  for (const sx of [x0 - 0.08, x1 + 0.08]) {
    for (const pz of [z0, cz - d * 0.22, cz + d * 0.22, z1]) {
      box(parts.concrete, 0.36, totalH + 0.4, 0.42, sx, (totalH + 0.4) / 2 + 0.2, pz);
    }
  }
  // Roof slab (occludes the interior from above), parapet and rooftop units
  box(parts.concreteDark, w + 0.7, 0.3, d + 0.7, cx, totalH + 0.15, cz);
  box(parts.concrete, w + 0.7, 0.6, 0.24, cx, totalH + 0.6, z1 + 0.23);
  box(parts.concrete, w + 0.7, 0.6, 0.24, cx, totalH + 0.6, z0 - 0.23);
  box(parts.concrete, 0.24, 0.6, d + 0.7, x0 - 0.23, totalH + 0.6, cz);
  box(parts.concrete, 0.24, 0.6, d + 0.7, x1 + 0.23, totalH + 0.6, cz);
  box(parts.roofUnit, Math.min(5.2, w * 0.18), 1.25, Math.min(3.2, d * 0.2), cx - w * 0.22, totalH + 0.92, cz - d * 0.16);
  box(parts.roofUnit, Math.min(4.2, w * 0.15), 1.0, Math.min(2.8, d * 0.18), cx + w * 0.2, totalH + 0.8, cz - d * 0.1);
  box(parts.wood, Math.min(7.5, w * 0.26), 0.14, Math.min(4.6, d * 0.3), cx + w * 0.03, totalH + 0.37, cz + d * 0.2);
  // Lobby entrance: a recessed premium portal with two glazed leaves, bronze
  // stiles, a mullion, pull handles and a threshold instead of a blank slab.
  const entX = cx;
  const ez = z1 + 0.06;
  box(parts.concreteDark, 5.4, 0.34, 1.5, entX, 0.17, ez + 0.62);      // threshold/step
  box(parts.frame, 4.6, 0.28, 0.5, entX, 3.06, ez + 0.2);              // head lintel
  box(parts.concrete, 5.1, 0.5, 0.9, entX, 3.34, ez + 0.42);           // canopy fascia
  box(parts.wood, 5.1, 0.12, 2.3, entX, 3.62, ez + 1.0);               // canopy soffit
  box(parts.concrete, 0.34, 3.06, 0.44, entX - 2.28, 1.53, ez + 0.16); // left jamb
  box(parts.concrete, 0.34, 3.06, 0.44, entX + 2.28, 1.53, ez + 0.16); // right jamb
  box(parts.frame, 0.12, 2.86, 0.2, entX, 1.43, ez + 0.06);            // centre mullion
  for (const side of [-1, 1]) {
    const lx = entX + side * 1.08;
    box(parts.glass, 1.02, 2.6, 0.08, lx, 1.42, ez);                   // glazed leaf
    box(parts.frame, 0.07, 2.62, 0.14, lx - 0.53, 1.42, ez + 0.02);    // hinge stile
    box(parts.frame, 0.07, 2.62, 0.14, lx + 0.53, 1.42, ez + 0.02);    // meeting stile
    box(parts.frame, 1.1, 0.09, 0.15, lx, 2.72, ez + 0.02);            // top rail
    box(parts.frame, 1.1, 0.13, 0.15, lx, 0.14, ez + 0.02);            // bottom rail
    box(parts.wood, 0.05, 0.9, 0.09, lx - side * 0.36, 1.24, ez + 0.1); // pull handle
  }
  box(parts.wood, 0.9, 0.16, 0.34, entX, 3.9, ez + 0.5);               // signage band
  return parts;
}

function FacadeInstances({ mat, items, shadow }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      dummy.position.set(it.p[0], it.p[1], it.p[2]);
      dummy.scale.set(it.s[0], it.s[1], it.s[2]);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  }, [items]);
  if (!items.length) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, items.length]}
      material={mat}
      castShadow={shadow}
      receiveShadow
      raycast={NO_RAYCAST}
      frustumCulled={false}
    >
      <boxGeometry args={[1, 1, 1]} />
    </instancedMesh>
  );
}

export function CondoFacade({
  mode, floorCount, compactCount, floorDist, openPlan = false, always = false,
  strength = 1, dimsOverride = null,
}) {
  const group = useRef();
  const levels = Math.max(1, floorCount || 1);
  const dims = useMemo(() => {
    if (dimsOverride) return dimsOverride;
    if (mode === 'real') return { cx: 0.5, cz: -0.3, w: 35.8, d: 26.2 };
    if (compactCount > 0) {
      const half = (compactCount * RW + (compactCount - 1) * 0.16) / 2;
      const w = (half + 0.08 + 0.24 + 0.22) * 2;
      const z0 = -RD / 2 - 0.26 - 0.24;
      const z1 = openPlan
        ? COMPACT_FRONT_Z1 + 0.5 + 0.24
        : RD / 2 + 2.0 + 0.16 + 0.5 + 0.24;
      return { cx: 0, cz: (z0 + z1) / 2, w, d: z1 - z0 };
    }
    return { cx: 0, cz: 0, w: PROC_W + 1.0, d: PROC_D + 1.2 };
  }, [mode, compactCount, openPlan, dimsOverride]);
  const parts = useMemo(() => buildFacadeParts(dims, levels), [dims, levels]);

  // Explicit on/off: the shell is either there or it is not — no distance pops.
  // `always=false` means the pre-facade (inside HQ) view, faded out smoothly.
  const kCur = useRef(always ? 1 : 0);

  useEffect(() => () => { FACADE_VIS.k = 0; }, []);

  useFrame((_, delta) => {
    const g = group.current;
    if (!g) return;
    const want = always
      ? clamp(typeof strength === 'number' ? strength : (strength?.current ?? 1), 0, 1)
      : 0;
    kCur.current = THREE.MathUtils.damp(kCur.current, want, 8, Math.min(delta, 0.05));
    const k = kCur.current < 0.004 ? 0 : clamp(kCur.current, 0, 1);
    FACADE_VIS.k = k;
    g.visible = k > 0.01;
    for (const key of Object.keys(FACADE_MATS)) {
      const m = FACADE_MATS[key];
      m.opacity = (m.userData.baseOpacity ?? 1) * k;
      m.depthWrite = k > 0.62;
    }
  });

  return (
    <group ref={group}>
      {Object.keys(FACADE_MATS).map((key) => (
        <FacadeInstances
          key={key}
          mat={FACADE_MATS[key]}
          items={parts[key]}
          shadow={key === 'concrete' || key === 'concreteDark' || key === 'frame' || key === 'wood'}
        />
      ))}
    </group>
  );
}

export function Grounds() {
  const trees = [
    [-14, 17, 1.05], [-9.5, 22.5, 0.92], [10.5, 22.5, 1.0], [15, 17, 0.95],
    [-20, 6, 1.1], [21, 5, 1.08], [-22.5, -8, 1.0], [23, -9, 1.12],
    [-16, 27, 0.96], [17, 27, 1.04], [-21, 18, 0.88], [22, 18, 0.9],
  ];
  const bollards = [-3.0, 4.0].flatMap((x) => [15.0, 18.2, 21.4, 24.6].map((z) => [x, z]));
  const lampPosts = [[-10.5, 16.5], [11.5, 16.5], [-10.5, 25.5], [11.5, 25.5]];
  return (
    <group>
      {/* Distant campus terrain */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.34, 0]} receiveShadow>
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#0c1526" roughness={0.96} />
      </mesh>
      {/* Concrete architectural apron under the building */}
      <mesh position={[0.5, -0.31, 1]} receiveShadow>
        <boxGeometry args={[46, 0.06, 38]} />
        <meshStandardMaterial color="#182235" roughness={0.9} metalness={0.04} />
      </mesh>
      {/* Subtle perimeter border curb */}
      <mesh position={[0.5, -0.275, 1]} receiveShadow>
        <boxGeometry args={[47.2, 0.04, 39.2]} />
        <meshStandardMaterial color="#111a2c" roughness={0.92} />
      </mesh>
      {/* Front plaza terrace */}
      <mesh position={[0.5, -0.28, 20.5]} receiveShadow>
        <boxGeometry args={[28, 0.08, 15]} />
        <meshStandardMaterial color="#1e2b42" roughness={0.88} />
      </mesh>
      {/* Paved entrance walkway with subtle center runner */}
      <mesh position={[0.5, -0.23, 19.6]} receiveShadow>
        <boxGeometry args={[5.8, 0.03, 16.8]} />
        <meshStandardMaterial color="#2c3e5e" roughness={0.82} />
      </mesh>
      {Array.from({ length: 8 }).map((_, i) => (
        <mesh key={`paver-${i}`} position={[0.5, -0.212, 12.6 + i * 2.0]} receiveShadow>
          <boxGeometry args={[5.0, 0.01, 1.5]} />
          <meshStandardMaterial color={i % 2 ? '#344769' : '#2e405f'} roughness={0.78} />
        </mesh>
      ))}
      {/* Landscaped front planter beds flanking the walkway */}
      {[-7.8, 8.8].map((px) => (
        <group key={`planter-${px}`} position={[px, -0.22, 18.8]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[9.2, 0.24, 5.2]} />
            <meshStandardMaterial color="#2b384e" roughness={0.88} />
          </mesh>
          <mesh position={[0, 0.13, 0]} receiveShadow>
            <boxGeometry args={[8.6, 0.04, 4.6]} />
            <meshStandardMaterial color="#17382b" roughness={0.96} />
          </mesh>
          {[-2.8, 0, 2.8].map((sx) => (
            <mesh key={sx} position={[sx, 0.42, (sx === 0 ? 0.6 : -0.5)]} castShadow>
              <dodecahedronGeometry args={[sx === 0 ? 0.68 : 0.52, 1]} />
              <meshStandardMaterial color={sx === 0 ? '#1f644b' : '#245845'} roughness={0.9} />
            </mesh>
          ))}
        </group>
      ))}
      {/* Warm entrance bollard lights along the walkway */}
      {bollards.map(([bx, bz], i) => (
        <group key={`bollard-${i}`} position={[bx, -0.24, bz]}>
          <mesh position={[0, 0.34, 0]} castShadow>
            <cylinderGeometry args={[0.075, 0.09, 0.68, 10]} />
            <meshStandardMaterial color="#1f2937" roughness={0.45} metalness={0.65} />
          </mesh>
          <mesh position={[0, 0.72, 0]}>
            <cylinderGeometry args={[0.07, 0.07, 0.12, 10]} />
            <meshStandardMaterial color="#fef3c7" emissive="#fbbf24" emissiveIntensity={1.6} roughness={0.2} />
          </mesh>
        </group>
      ))}
      {/* Modern plaza lamp posts */}
      {lampPosts.map(([lx, lz], i) => (
        <group key={`lamp-${i}`} position={[lx, -0.26, lz]}>
          <mesh position={[0, 2.2, 0]} castShadow>
            <cylinderGeometry args={[0.07, 0.11, 4.4, 10]} />
            <meshStandardMaterial color="#263142" roughness={0.4} metalness={0.7} />
          </mesh>
          <mesh position={[0, 4.45, 0]}>
            <boxGeometry args={[0.55, 0.12, 0.55]} />
            <meshStandardMaterial color="#fef3c7" emissive="#fde68a" emissiveIntensity={1.4} roughness={0.25} />
          </mesh>
          <mesh position={[0, 4.55, 0]} castShadow>
            <boxGeometry args={[0.72, 0.08, 0.72]} />
            <meshStandardMaterial color="#1e293b" roughness={0.4} metalness={0.75} />
          </mesh>
        </group>
      ))}
      {/* Stylized multi-layer campus trees */}
      {trees.map(([x, z, s], i) => (
        <group key={i} position={[x, -0.28, z]} scale={s}>
          <mesh position={[0, 0.95, 0]} castShadow>
            <cylinderGeometry args={[0.14, 0.22, 1.9, 8]} />
            <meshStandardMaterial color="#423225" roughness={0.95} />
          </mesh>
          <mesh position={[0, 2.55, 0]} castShadow>
            <icosahedronGeometry args={[1.18, 1]} />
            <meshStandardMaterial color={i % 2 ? '#1e634a' : '#256f53'} roughness={0.88} />
          </mesh>
          <mesh position={[0.42, 2.05, 0.18]} castShadow>
            <icosahedronGeometry args={[0.72, 1]} />
            <meshStandardMaterial color="#1b523f" roughness={0.9} />
          </mesh>
          <mesh position={[-0.38, 2.95, -0.15]} castShadow>
            <icosahedronGeometry args={[0.62, 1]} />
            <meshStandardMaterial color="#2f8564" roughness={0.86} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function ProcBuilding({ floors, totalAgents }) {
  const count = Math.max(1, floors.length);
  const totalH = count * FLOOR_H;
  return (
    <group>
      {floors.map((f) => {
        const y0 = (f.number - 1) * FLOOR_H;
        const glassFor = (seed) => (seed % 5 === 0 ? PM.glassB : seed % 3 === 0 ? PM.glassC : PM.glassA);
        return (
          <group key={f.number}>
            <mesh position={[0, y0 - 0.15, 0]} material={PM.slab} castShadow receiveShadow>
              <boxGeometry args={[PROC_W + 0.72, 0.3, PROC_D + 0.72]} />
            </mesh>
            {[0, 1, 2].map((col) => {
              const cx = -PROC_W / 2 + 0.16 + col * (RW + 0.16) + RW / 2;
              return (
                <group key={col}>
                  <mesh position={[cx, y0 + 2.08, PROC_D / 2 + 0.02]} material={glassFor(f.number * 3 + col)} castShadow>
                    <boxGeometry args={[RW - 0.62, 2.95, 0.1]} />
                  </mesh>
                  <mesh position={[cx, y0 + 2.08, -PROC_D / 2 - 0.02]} material={glassFor(f.number * 5 + col + 2)} castShadow>
                    <boxGeometry args={[RW - 0.62, 2.95, 0.1]} />
                  </mesh>
                </group>
              );
            })}
            {[0, 1].map((row) => (
              <group key={row}>
                {[1, -1].map((side) => (
                  <mesh
                    key={side}
                    position={[side * (PROC_W / 2 + 0.02), y0 + 2.08, row === 0 ? PROC_D / 2 - 0.16 - RD / 2 : -PROC_D / 2 + 0.16 + RD / 2]}
                    material={glassFor(f.number * 7 + row * 2 + (side > 0 ? 1 : 4))}
                    castShadow
                  >
                    <boxGeometry args={[0.1, 2.95, RD - 0.62]} />
                  </mesh>
                ))}
              </group>
            ))}
            {[0, 1, 2, 3].map((i) => {
              const x = -PROC_W / 2 + 0.16 + i * (RW + 0.16) - (i === 3 ? 0.16 : i === 0 ? -0.16 : 0);
              return (
                <group key={i}>
                  <mesh position={[x, y0 + 2.0, PROC_D / 2 + 0.08]} material={PM.frame} castShadow>
                    <boxGeometry args={[0.3, 3.72, 0.42]} />
                  </mesh>
                  <mesh position={[x, y0 + 2.0, -PROC_D / 2 - 0.08]} material={PM.frame} castShadow>
                    <boxGeometry args={[0.3, 3.72, 0.42]} />
                  </mesh>
                </group>
              );
            })}
            {[-1, 1].map((side) =>
              [PROC_D / 2, 1.38, -1.38, -PROC_D / 2].map((z, i) => (
                <mesh key={`${side}:${i}`} position={[side * (PROC_W / 2 + 0.08), y0 + 2.0, z]} material={PM.frame} castShadow>
                  <boxGeometry args={[0.42, 3.72, 0.36]} />
                </mesh>
              )),
            )}
          </group>
        );
      })}

      <mesh position={[0, totalH + 0.08, 0]} material={PM.roof} castShadow receiveShadow>
        <boxGeometry args={[PROC_W + 1.3, 0.36, PROC_D + 1.3]} />
      </mesh>
      <mesh position={[0, totalH + 0.4, 0]} material={PM.wallDark} castShadow>
        <boxGeometry args={[PROC_W - 1.6, 0.28, PROC_D - 1.6]} />
      </mesh>
      {[[-8, -2], [7.5, -1.5]].map(([x, z], i) => (
        <mesh key={i} position={[x, totalH + 1.05, z]} material={PM.roofUnit} castShadow>
          <boxGeometry args={[i ? 4.6 : 5.4, 1.1, 2.6]} />
        </mesh>
      ))}
      <mesh position={[-1, totalH + 2.6, 2.2]} material={PM.antenna} castShadow>
        <cylinderGeometry args={[0.06, 0.1, 4.4, 8]} />
      </mesh>
      <mesh position={[-1, totalH + 4.9, 2.2]} material={PM.beacon}>
        <sphereGeometry args={[0.16, 12, 12]} />
      </mesh>

      {/* Entrance */}
      <mesh position={[0, -0.22, PROC_D / 2 + 1.7]} material={PM.slab} receiveShadow>
        <boxGeometry args={[10.4, 0.14, 3.4]} />
      </mesh>
      <mesh position={[0, 3.25, PROC_D / 2 + 1.35]} material={PM.frame} castShadow>
        <boxGeometry args={[8.4, 0.26, 2.7]} />
      </mesh>
      {[-3.8, 3.8].map((x) => (
        <mesh key={x} position={[x, 1.55, PROC_D / 2 + 2.45]} material={PM.frame} castShadow>
          <cylinderGeometry args={[0.15, 0.15, 3.3, 10]} />
        </mesh>
      ))}
      <mesh position={[0, 1.42, PROC_D / 2 + 0.09]}>
        <boxGeometry args={[4.4, 2.7, 0.12]} />
        <meshStandardMaterial color="#8ab6dc" roughness={0.15} metalness={0.5} emissive="#ffd9a8" emissiveIntensity={0.28} />
      </mesh>
      {/* Mounted above the entrance canopy, clear of the porch roof. */}
      <BrandBoard position={[0, 5.55, PROC_D / 2 + 0.18]} width={8.0} height={3.6} />
      <SpriteLabel
        title="Edulari HQ"
        subtitle={`${floors.length} ${floors.length === 1 ? 'floor' : 'floors'} · ${totalAgents} AI instructors`}
        accent="#7c6cf6"
        position={[0, totalH + 5.7, 0]}
        width={7.6}
      />
    </group>
  );
}

function RoomWalls({ slot, base, selected }) {
  const { x0, x1, z0, z1, cx, cz, row } = slot;
  const t = 0.13;
  const backH = row === 0 ? 2.15 : 1.55;
  const frontH = row === 0 ? 0.72 : 1.05;
  const sideH = 1.35;
  const wallMat = selected ? PM.trim : PM.wall;
  return (
    <group>
      <mesh position={[cx, base + backH / 2, z0 + t / 2]} material={wallMat} castShadow receiveShadow>
        <boxGeometry args={[RW, backH, t]} />
      </mesh>
      <mesh position={[cx, base + frontH / 2, z1 - t / 2]} material={wallMat} castShadow receiveShadow>
        <boxGeometry args={[RW, frontH, t]} />
      </mesh>
      <mesh position={[x0 + t / 2, base + sideH / 2, cz]} material={wallMat} castShadow receiveShadow>
        <boxGeometry args={[t, sideH, RD]} />
      </mesh>
      <mesh position={[x1 - t / 2, base + sideH / 2, cz]} material={wallMat} castShadow receiveShadow>
        <boxGeometry args={[t, sideH, RD]} />
      </mesh>
    </group>
  );
}

function LiteSeat({ seat, base, onAgent, onHover, onHoverOut, allowClick, talking = false, lean = 0, reducedMotion }) {
  const { agent } = seat;
  const [dx, dz] = seat.desk;
  const [sx, sz] = seat.seat;
  const s = seat.scale ?? 1;
  const bodyMat = PM.bodies[(agent.name?.charCodeAt(0) || 0) % PM.bodies.length];
  const skinMat = PM.skins[avatarSeed(agent.agentId) % PM.skins.length];
  const hairMat = PM.hairs[avatarSeed(`${agent.agentId}:hair`) % PM.hairs.length];
  const hairStyle = avatarSeed(agent.agentId) % 3;
  const accentMat = ACCENT_MATS[agent.state] || ACCENT_MATS.idle;
  const body = useRef();
  const armL = useRef();
  const armR = useRef();
  const phase = (avatarSeed(agent.agentId) % 628) / 100;
  const hoverInfo = {
    title: agent.name,
    sub: `${STATE_LABELS[agent.state] || agent.state} · ${agent.subject}${agent.currentTask ? ` · ${agent.currentTask}` : ''}`,
  };
  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    if (body.current) {
      body.current.position.y = reducedMotion ? 0 : Math.sin(t * 2.2 + phase) * 0.018;
      body.current.rotation.y = THREE.MathUtils.damp(body.current.rotation.y, talking ? lean * 1.1 : 0, 6, delta);
    }
    const isWorking = agent.state === 'working';
    const typeBob = reducedMotion ? 0 : Math.sin(t * 9 + phase) * (isWorking ? 0.14 : 0.04);
    const talkWave = reducedMotion ? 0 : Math.sin(t * 5.2 + phase) * 0.22;
    // Rotate arms forward/back (X) from the shoulder socket instead of flaring Z outward,
    // keeping both shoulders and hands firmly attached to the torso at all times.
    if (armL.current) {
      armL.current.rotation.x = THREE.MathUtils.damp(armL.current.rotation.x, talking ? 0.72 + talkWave : 0.62 + typeBob, 8, delta);
      armL.current.rotation.z = THREE.MathUtils.damp(armL.current.rotation.z, talking ? -0.1 : -0.05, 8, delta);
    }
    if (armR.current) {
      armR.current.rotation.x = THREE.MathUtils.damp(armR.current.rotation.x, talking ? 0.76 - talkWave : 0.62 - typeBob, 8, delta);
      armR.current.rotation.z = THREE.MathUtils.damp(armR.current.rotation.z, talking ? 0.1 : 0.05, 8, delta);
    }
  });
  return (
    <group>
      <mesh position={[dx, base + 0.74 * s, dz]} material={PM.desk} castShadow receiveShadow>
        <boxGeometry args={[1.5 * s, 0.06, 0.72 * s]} />
      </mesh>
      <mesh position={[dx, base + 0.37 * s, dz - 0.05 * s]} material={PM.deskLeg} castShadow>
        <boxGeometry args={[1.28 * s, 0.05 * s, 0.58 * s]} />
      </mesh>
      <mesh position={[dx - 0.58 * s, base + 0.37 * s, dz]} material={PM.deskLeg} castShadow>
        <boxGeometry args={[0.07 * s, 0.74 * s, 0.62 * s]} />
      </mesh>
      <mesh position={[dx + 0.58 * s, base + 0.37 * s, dz]} material={PM.deskLeg} castShadow>
        <boxGeometry args={[0.07 * s, 0.74 * s, 0.62 * s]} />
      </mesh>
      <mesh position={[dx, base + 0.99 * s, dz - 0.12 * s]} material={PM.monitor} castShadow>
        <boxGeometry args={[0.58 * s, 0.34 * s, 0.05 * s]} />
      </mesh>
      <mesh position={[dx, base + 0.96 * s, dz - 0.095 * s]} material={PM.screen}>
        <planeGeometry args={[0.5 * s, 0.27 * s]} />
      </mesh>
      <mesh position={[dx, base + 0.83 * s, dz - 0.12 * s]} material={PM.deskLeg}>
        <boxGeometry args={[0.16 * s, 0.18 * s, 0.06 * s]} />
      </mesh>
      <mesh position={[sx, base + 0.45 * s, sz]} material={PM.chair} castShadow>
        <boxGeometry args={[0.46 * s, 0.07 * s, 0.46 * s]} />
      </mesh>
      <mesh position={[sx, base + 0.76 * s, sz + 0.2 * s]} material={PM.chair} castShadow>
        <boxGeometry args={[0.44 * s, 0.56 * s, 0.06 * s]} />
      </mesh>
      <group position={[sx, base, sz]}>
        <group ref={body}>
          <mesh position={[0, 0.87, 0]} scale={[1, 1, 0.7]} material={bodyMat} castShadow>
            <cylinderGeometry args={[0.175, 0.13, 0.5, 14]} />
          </mesh>
          <mesh position={[0, 1.075, 0]} scale={[0.195, 0.075, 0.115]} material={bodyMat} castShadow>
            <sphereGeometry args={[1, 14, 10]} />
          </mesh>
          <mesh position={[0, 1.15, 0]} material={skinMat} castShadow>
            <cylinderGeometry args={[0.05, 0.055, 0.09, 10]} />
          </mesh>
          <mesh position={[0, 1.27, 0]} scale={[1, 1.08, 0.97]} material={skinMat} castShadow>
            <sphereGeometry args={[0.135, 16, 12]} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * 0.045, 1.288, -0.118]} material={PM.monitor}>
              <sphereGeometry args={[0.011, 8, 8]} />
            </mesh>
          ))}
          <mesh position={[0, 1.26, -0.132]} rotation={[-Math.PI / 2, 0, 0]} material={skinMat} castShadow>
            <coneGeometry args={[0.016, 0.04, 8]} />
          </mesh>
          <mesh position={[0, 1.23, -0.122]} material={PM.trim}>
            <boxGeometry args={[0.04, 0.007, 0.007]} />
          </mesh>
          <mesh position={[0, 1.315, 0.01]} material={hairMat} castShadow>
            <sphereGeometry args={[0.14, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
          </mesh>
          {hairStyle > 0 ? (
            <mesh position={[0, 1.245, 0.075]} scale={[0.92, 1.05, 0.58]} material={hairMat} castShadow>
              <sphereGeometry args={[0.12, 12, 10]} />
            </mesh>
          ) : null}
          {hairStyle === 2 ? (
            <mesh position={[0, 1.345, 0.085]} scale={[0.8, 0.85, 0.8]} material={hairMat} castShadow>
              <sphereGeometry args={[0.07, 10, 8]} />
            </mesh>
          ) : null}
          {/* Connected left arm anchored inside torso shoulder socket */}
          <group ref={armL} position={[-0.168, 1.07, -0.01]} rotation={[0.62, 0, -0.05]}>
            <mesh material={bodyMat} castShadow>
              <sphereGeometry args={[0.058, 10, 10]} />
            </mesh>
            <mesh position={[0, -0.14, 0]} material={bodyMat} castShadow>
              <capsuleGeometry args={[0.044, 0.22, 4, 8]} />
            </mesh>
            <mesh position={[0, -0.295, -0.005]} scale={[0.9, 1.0, 0.85]} material={skinMat} castShadow>
              <sphereGeometry args={[0.044, 10, 8]} />
            </mesh>
          </group>
          {/* Connected right arm anchored inside torso shoulder socket */}
          <group ref={armR} position={[0.168, 1.07, -0.01]} rotation={[0.62, 0, 0.05]}>
            <mesh material={bodyMat} castShadow>
              <sphereGeometry args={[0.058, 10, 10]} />
            </mesh>
            <mesh position={[0, -0.14, 0]} material={bodyMat} castShadow>
              <capsuleGeometry args={[0.044, 0.22, 4, 8]} />
            </mesh>
            <mesh position={[0, -0.295, -0.005]} scale={[0.9, 1.0, 0.85]} material={skinMat} castShadow>
              <sphereGeometry args={[0.044, 10, 8]} />
            </mesh>
          </group>
          <mesh position={[0, 1.005, -0.128]} material={accentMat}>
            <sphereGeometry args={[0.045, 10, 10]} />
          </mesh>
        </group>
        <mesh
          position={[0, 0.85, 0]}
          onClick={(e) => {
            e.stopPropagation();
            if (allowClick()) onAgent(agent.agentId);
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            onHover(hoverInfo, e);
          }}
          onPointerOut={(e) => {
            e.stopPropagation();
            onHoverOut();
          }}
        >
          <boxGeometry args={[0.95, 1.7, 0.95]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

function ProcRoom({
  room, index, floorNo, base, mode, selected, hovered, compactCount, totalRooms = 6,
  onRoom, onAgent, onHover, onHoverOut, allowClick, reducedMotion,
}) {
  const slot = useMemo(() => roomSlot(index, compactCount, totalRooms), [index, compactCount, totalRooms]);
  const usable = useMemo(
    () => ({ x0: slot.x0 + 0.58, x1: slot.x1 - 0.58, z0: slot.z0 + 0.6, z1: slot.z1 - 0.58 }),
    [slot],
  );
  const grid = useMemo(
    () => layoutDesks(usable.x0, usable.x1, usable.z0, usable.z1, room.desks.length),
    [usable, room.desks.length],
  );
  const seats = useMemo(
    () => grid.seats.map((st, i) => ({ ...st, agent: room.desks[i], scale: grid.scale })),
    [grid, room.desks],
  );
  const { pairs, activePair } = useTalkCycle(seats.length, reducedMotion, avatarSeed(room.id));
  const accent = roomAccent(room.desks);
  const w = slot.x1 - slot.x0;
  const d = slot.z1 - slot.z0;
  const roomHover = {
    title: room.name,
    sub: `${roomSubtitle(room.desks)} · click to focus`,
  };
  const talking = new Set(activePair >= 0 && pairs[activePair] ? pairs[activePair] : []);
  const bubble = activePair >= 0 && pairs[activePair] ? pairMidpoint(seats, pairs[activePair]) : null;

  const shell = (
    <group>
      <mesh position={[slot.cx, base + 0.015, slot.cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[w - 0.26, d - 0.26]} />
        <primitive object={PM.floors[index % PM.floors.length]} attach="material" />
      </mesh>
      <mesh position={[slot.cx, base + 0.034, slot.cz]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[(w - 0.8) * 0.78, (d - 1.1) * 0.72]} />
        <meshStandardMaterial color={index % 2 ? '#a9b1bd' : '#b9ad9c'} roughness={0.95} transparent opacity={0.35} depthWrite={false} />
      </mesh>
      <RoomWalls slot={slot} base={base} selected={selected} />
      {(selected || hovered) && (
        <mesh position={[slot.cx, base + 0.045, slot.cz]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w - 0.2, d - 0.2]} />
          <meshBasicMaterial color={accent} transparent opacity={selected ? 0.16 : 0.08} depthWrite={false} />
        </mesh>
      )}
    </group>
  );

  if (mode === 'shell') return <group>{shell}</group>;

  if (mode === 'lite') {
    return (
      <group
        onClick={(e) => {
          e.stopPropagation();
          if (allowClick()) onRoom(room, floorNo);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(roomHover, e);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverOut();
        }}
      >
        {shell}
        <mesh position={[slot.cx, base + 0.06, slot.cz]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w - 0.2, d - 0.2]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
        {grid.partitions.map((p, i) => (
          <PartitionPanel key={i} p={p} elev={base} selected={selected} />
        ))}
        {seats.map((seat, i) => (
          <LiteSeat
            key={seat.agent.agentId}
            seat={seat}
            base={base}
            onAgent={onAgent}
            onHover={onHover}
            onHoverOut={onHoverOut}
            allowClick={allowClick}
            talking={talking.has(i)}
            lean={talking.has(i) && activePair >= 0 && pairs[activePair]
              ? pairLean(seats, i, pairs[activePair][pairs[activePair][0] === i ? 1 : 0])
              : 0}
            reducedMotion={reducedMotion}
          />
        ))}
        {bubble ? <ChatBubble position={[bubble[0], base + 2.75, bubble[2]]} visible scale={0.85} /> : null}
        <SpriteLabel
          title={room.name}
          subtitle={roomSubtitle(room.desks)}
          accent={accent}
          position={[slot.cx, base + 2.85, slot.cz]}
          width={2.9}
          interior
        />
      </group>
    );
  }

  /* Full real-asset room (selected room, max 24 agents) */
  const showLabels = seats.length <= 8;
  return (
    <group>
      {shell}
      {grid.partitions.map((p, i) => (
        <PartitionPanel key={i} p={p} elev={base} selected />
      ))}
      <Prop url={`${ASSETS}/furniture/whiteboard.glb`} position={[slot.cx, base + 0.55, slot.z0 + 0.2]} />
      <Prop url={`${ASSETS}/furniture/plant_large.glb`} position={[slot.x1 - 0.62, base, slot.z0 + 0.6]} scale={0.9} />
      <Prop url={`${ASSETS}/furniture/bookshelf.glb`} position={[slot.x0 + 0.58, base, slot.z0 + 0.72]} rotation={[0, Math.PI / 2, 0]} scale={0.82} />
      {seats.map((seat, i) => (
        <DeskUnit
          key={seat.agent.agentId}
          seat={seat}
          elev={base}
          showLabel={showLabels}
          labelWidth={2.0}
          reducedMotion={reducedMotion}
          selected
          onPick={onAgent}
          allowClick={allowClick}
          onHover={onHover}
          onHoverOut={onHoverOut}
          mood={talking.has(i) ? 'talk' : 'work'}
          lean={talking.has(i) && activePair >= 0 && pairs[activePair]
            ? pairLean(seats, i, pairs[activePair][pairs[activePair][0] === i ? 1 : 0])
            : 0}
        />
      ))}
      {bubble ? <ChatBubble position={[bubble[0], base + 2.85, bubble[2]]} visible scale={0.92} /> : null}
    </group>
  );
}

function ProcHubs({ base, z = 0, spread = 4.6, onCabin, onBrain, pending, allowClick, onHover, onHoverOut }) {
  return (
    <group>
      <group
        position={[-spread, base + 1.25, z]}
        onClick={(e) => {
          e.stopPropagation();
          if (allowClick()) onBrain();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover({ title: 'Shared Brain', sub: 'Work assignment hub · click to open' }, e);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverOut();
        }}
      >
        <BrainCore />
        <mesh position={[0, -1.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.5, 0.57, 36]} />
          <meshBasicMaterial color="#a5b4fc" transparent opacity={0.65} side={THREE.DoubleSide} />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.62, 12, 12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
        <SpriteLabel title="Shared Brain" subtitle="Work assignment" accent="#818cf8" position={[0, 1.05, 0]} width={1.9} interior />
      </group>
      <group
        position={[spread, base, z]}
        scale={0.82}
        onClick={(e) => {
          e.stopPropagation();
          if (allowClick()) onCabin();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover({ title: 'Command cabin', sub: pending > 0 ? `${pending} awaiting approval · click to review` : 'Approvals desk · click to open' }, e);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverOut();
        }}
      >
        <Prop url={`${ASSETS}/furniture/desk_exec.glb`} position={[0, 0, 0]} />
        <Prop url={`${ASSETS}/furniture/chair.glb`} position={[0, 0, 0.85]} rotation={[0, Math.PI, 0]} />
        {pending > 0 && (
          <mesh position={[1.15, 1.35, -0.1]}>
            <sphereGeometry args={[0.14, 14, 14]} />
            <meshStandardMaterial color="#f87171" emissive="#f87171" emissiveIntensity={1.4} />
          </mesh>
        )}
        <mesh position={[0, 1.15, 0]}>
          <boxGeometry args={[2.9, 2.6, 2.0]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
        <SpriteLabel title="Command cabin" subtitle={pending > 0 ? `${pending} awaiting approval` : 'Approvals'} accent="#f472b6" position={[0, 2.7, 0]} width={2.5} interior />
      </group>
    </group>
  );
}

/* Open/synthetic floors: the same furnished walkable workspace used in
   possession, so an empty upper storey never reuses floor 1's rooms. */
function SynthFloor({ floorData, floorNo, base, floorCount }) {
  const world = useMemo(
    () => buildProcWorld(floorData, floorNo, floorCount),
    [floorData, floorNo, floorCount],
  );
  const walls = world.walls || [];
  const items = world.items || [];
  const stairs = world.stairs || [];
  return (
    <group position={[0, base, 0]}>
      {walls.map((w, i) => {
        const ww = Math.max(0.04, w.x1 - w.x0);
        const wd = Math.max(0.04, w.z1 - w.z0);
        const h = w.h || 2.6;
        return (
          <mesh
            key={`sw${i}`}
            position={[(w.x0 + w.x1) / 2, h / 2, (w.z0 + w.z1) / 2]}
            material={w.glass ? PM.glassA : PM.wall}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[ww, h, wd]} />
          </mesh>
        );
      })}
      {(world.partitions || []).map((p, i) => (
        <PartitionPanel key={`sp${i}`} p={p} elev={0} />
      ))}
      {items.map((it) => {
        const glb = GLB_FOR_KIND[it.kind];
        if (glb) {
          return (
            <Prop
              key={it.id}
              url={`${ASSETS}/furniture/${glb}`}
              position={[it.x, it.elev || 0, it.z]}
              rotation={[0, it.rot || 0, 0]}
              scale={it.scale ?? 1}
            />
          );
        }
        if (it.kind === 'glass_panel') {
          return (
            <group key={it.id} position={[it.x, it.elev || 0, it.z]} rotation={[0, it.rot || 0, 0]} scale={it.scale ?? 1}>
              <mesh position={[0, 1.05, 0]} material={PM.glassA}>
                <boxGeometry args={[2.2, 2.05, 0.06]} />
              </mesh>
              <mesh position={[0, 2.09, 0]} material={PM.frame}>
                <boxGeometry args={[2.24, 0.08, 0.09]} />
              </mesh>
              <mesh position={[0, 0.04, 0]} material={PM.frame}>
                <boxGeometry args={[2.24, 0.06, 0.09]} />
              </mesh>
            </group>
          );
        }
        if (it.kind === 'rug') {
          return (
            <group key={it.id} position={[it.x, (it.elev || 0) + 0.04, it.z]} rotation={[0, it.rot || 0, 0]} scale={it.scale ?? 1}>
              <mesh rotation={[-Math.PI / 2, 0, 0]} material={PM.rug} receiveShadow>
                <planeGeometry args={[3.0, 2.0]} />
              </mesh>
            </group>
          );
        }
        if (it.kind === 'pmonitor') {
          return (
            <group key={it.id} position={[it.x, it.elev || 0, it.z]} rotation={[0, it.rot || 0, 0]} scale={it.scale ?? 1}>
              <mesh position={[0, 0.42, 0]} material={PM.monitor}>
                <boxGeometry args={[0.54, 0.34, 0.05]} />
              </mesh>
              <mesh position={[0, 0.42, 0.032]} material={PM.screen}>
                <boxGeometry args={[0.46, 0.26, 0.02]} />
              </mesh>
              <mesh position={[0, 0.15, 0]} material={PM.monitor}>
                <boxGeometry args={[0.07, 0.3, 0.07]} />
              </mesh>
            </group>
          );
        }
        return null;
      })}
      {stairs.map((s) => {
        const v = s.visual;
        if (!v) return null;
        const run = v.depth / Math.max(1, v.steps);
        const rise = 0.3;
        const front = v.z + v.depth / 2;
        if (s.dir === 'down') {
          return (
            <group key={s.id}>
              <mesh position={[v.x, 0.025, v.z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
                <planeGeometry args={[v.w, v.depth]} />
                <meshStandardMaterial color="#1d2638" roughness={0.85} />
              </mesh>
              {Array.from({ length: Math.min(4, v.steps) }).map((_, i) => (
                <mesh key={i} position={[v.x, 0.036, front - run * (i + 0.5)]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[v.w - 0.08, run * 0.34]} />
                  <meshStandardMaterial color={i % 2 ? '#4b5a75' : '#3b4a63'} roughness={0.7} />
                </mesh>
              ))}
              {[-1, 1].map((side) => (
                <mesh key={side} position={[v.x + side * (v.w / 2 + 0.04), 0.55, v.z]} castShadow>
                  <boxGeometry args={[0.07, 1.1, v.depth]} />
                  <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.35} />
                </mesh>
              ))}
            </group>
          );
        }
        return (
          <group key={s.id}>
            {Array.from({ length: v.steps }).map((_, i) => (
              <mesh key={i} position={[v.x, ((i + 1) * rise) / 2, front - run * (i + 0.5)]} castShadow receiveShadow>
                <boxGeometry args={[v.w, (i + 1) * rise, run + 0.02]} />
                <meshStandardMaterial color={i % 2 ? '#7d8798' : '#8b95a7'} roughness={0.7} />
              </mesh>
            ))}
            {[-1, 1].map((side) => (
              <mesh key={side} position={[v.x + side * (v.w / 2 + 0.05), (v.steps * rise) / 2, v.z]} castShadow>
                <boxGeometry args={[0.08, v.steps * rise, v.depth]} />
                <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.35} />
              </mesh>
            ))}
            <mesh position={[v.x, v.steps * rise + 0.035, v.z]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[v.w * 0.66, v.depth * 0.56]} />
              <meshBasicMaterial color="#fbbf24" transparent opacity={0.72} depthWrite={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function StaffMember({ route, base, seed, propKind, speed = 1.25, reducedMotion }) {
  const root = useRef();
  const legL = useRef();
  const legR = useRef();
  const armL = useRef();
  const armR = useRef();
  const progress = useRef((seed * 0.27) % route.length);
  const pauseTimer = useRef(0);
  const bodyMat = PM.bodies[seed % PM.bodies.length];
  const skinMat = PM.skins[seed % PM.skins.length];
  const hairMat = PM.hairs[(seed + 2) % PM.hairs.length];
  const pantsMat = PM.monitor;

  useFrame(({ clock }, delta) => {
    const g = root.current;
    if (!g || !route.length) return;
    const dt = Math.min(delta, 0.05);
    let walking = false;

    if (!reducedMotion) {
      if (pauseTimer.current > 0) {
        pauseTimer.current = Math.max(0, pauseTimer.current - dt);
      } else {
        const curIdx = Math.floor(progress.current) % route.length;
        const nextIdx = (curIdx + 1) % route.length;
        const a = route[curIdx];
        const b = route[nextIdx];
        const segLen = Math.max(0.1, Math.hypot(b[0] - a[0], b[1] - a[1]));
        const nextProg = progress.current + (speed * dt) / segLen;
        if (Math.floor(nextProg) !== Math.floor(progress.current)) {
          progress.current = Math.floor(nextProg) % route.length;
          // Brief stop as if delivering a document, tablet, or parcel.
          pauseTimer.current = 1.1 + ((seed % 3) * 0.45);
        } else {
          progress.current = nextProg;
        }
        walking = pauseTimer.current <= 0;
        const idx = Math.floor(progress.current) % route.length;
        const frac = progress.current - Math.floor(progress.current);
        const p0 = route[idx];
        const p1 = route[(idx + 1) % route.length];
        const x = p0[0] + (p1[0] - p0[0]) * frac;
        const z = p0[1] + (p1[1] - p0[1]) * frac;
        g.position.set(x, base + (walking ? Math.abs(Math.sin(clock.elapsedTime * 7.5 + seed)) * 0.032 : 0), z);
        const heading = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
        const curYaw = g.rotation.y;
        const diff = ((heading - curYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        g.rotation.y = curYaw + diff * Math.min(1, dt * 7);
      }
    } else {
      const p0 = route[Math.floor(progress.current) % route.length];
      g.position.set(p0[0], base, p0[1]);
    }

    const swing = walking ? Math.sin(clock.elapsedTime * 7.5 + seed) * 0.48 : 0;
    if (legL.current) legL.current.rotation.x = swing;
    if (legR.current) legR.current.rotation.x = -swing;
    // Arms hold the carried item forward cleanly attached at the shoulder sockets.
    if (armL.current) armL.current.rotation.x = -0.82 + swing * 0.08;
    if (armR.current) armR.current.rotation.x = -0.82 - swing * 0.08;
  });

  return (
    <group ref={root} raycast={NO_RAYCAST}>
      {/* Legs */}
      <group ref={legL} position={[-0.085, 0.56, 0]}>
        <mesh position={[0, -0.26, 0]} material={pantsMat} castShadow>
          <capsuleGeometry args={[0.055, 0.42, 4, 8]} />
        </mesh>
      </group>
      <group ref={legR} position={[0.085, 0.56, 0]}>
        <mesh position={[0, -0.26, 0]} material={pantsMat} castShadow>
          <capsuleGeometry args={[0.055, 0.42, 4, 8]} />
        </mesh>
      </group>
      {/* Torso */}
      <mesh position={[0, 0.88, 0]} scale={[1, 1, 0.72]} material={bodyMat} castShadow>
        <cylinderGeometry args={[0.165, 0.135, 0.52, 12]} />
      </mesh>
      {/* Neck & Head */}
      <mesh position={[0, 1.19, 0]} material={skinMat} castShadow>
        <cylinderGeometry args={[0.045, 0.05, 0.08, 10]} />
      </mesh>
      <mesh position={[0, 1.32, 0]} scale={[1, 1.06, 0.96]} material={skinMat} castShadow>
        <sphereGeometry args={[0.128, 14, 12]} />
      </mesh>
      <mesh position={[0, 1.36, -0.01]} material={hairMat} castShadow>
        <sphereGeometry args={[0.132, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
      </mesh>
      {/* Connected arms holding prop forward */}
      <group ref={armL} position={[-0.168, 1.06, 0.01]}>
        <mesh material={bodyMat} castShadow><sphereGeometry args={[0.052, 8, 8]} /></mesh>
        <mesh position={[0, -0.14, 0]} material={bodyMat} castShadow><capsuleGeometry args={[0.04, 0.22, 4, 8]} /></mesh>
        <mesh position={[0, -0.29, 0]} material={skinMat}><sphereGeometry args={[0.04, 8, 8]} /></mesh>
      </group>
      <group ref={armR} position={[0.168, 1.06, 0.01]}>
        <mesh material={bodyMat} castShadow><sphereGeometry args={[0.052, 8, 8]} /></mesh>
        <mesh position={[0, -0.14, 0]} material={bodyMat} castShadow><capsuleGeometry args={[0.04, 0.22, 4, 8]} /></mesh>
        <mesh position={[0, -0.29, 0]} material={skinMat}><sphereGeometry args={[0.04, 8, 8]} /></mesh>
      </group>
      {/* Carried item (tablet, folder, parcel box, or coffee tray) */}
      {propKind === 'tablet' ? (
        <group position={[0, 0.94, 0.28]} rotation={[-0.55, 0, 0]}>
          <mesh castShadow><boxGeometry args={[0.26, 0.024, 0.19]} /><meshStandardMaterial color="#0f172a" roughness={0.35} metalness={0.5} /></mesh>
          <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[0.22, 0.15]} /><meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={1.1} /></mesh>
        </group>
      ) : propKind === 'folder' ? (
        <mesh position={[0, 0.94, 0.27]} rotation={[0.15, 0, 0]} castShadow>
          <boxGeometry args={[0.28, 0.05, 0.22]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.7} />
        </mesh>
      ) : propKind === 'coffee' ? (
        <group position={[0, 0.92, 0.29]}>
          <mesh castShadow><boxGeometry args={[0.3, 0.022, 0.2]} /><meshStandardMaterial color="#57534e" roughness={0.6} /></mesh>
          {[-0.07, 0.07].map((cx) => (
            <mesh key={cx} position={[cx, 0.06, 0]} castShadow>
              <cylinderGeometry args={[0.04, 0.032, 0.1, 10]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.5} />
            </mesh>
          ))}
        </group>
      ) : (
        <mesh position={[0, 0.95, 0.28]} castShadow>
          <boxGeometry args={[0.28, 0.22, 0.24]} />
          <meshStandardMaterial color="#c29563" roughness={0.85} />
        </mesh>
      )}
    </group>
  );
}

/** At least 6 autonomous, non-controllable staff couriers per floor. */
function OfficeStaff({ base, floorNo, halfW, corridorZ, reducedMotion }) {
  const routes = useMemo(() => {
    const xL = -Math.max(4, halfW - 1.6);
    const xR = Math.max(4, halfW - 1.6);
    const xM = 0;
    const zC = corridorZ;
    return [
      { route: [[xL, zC - 0.55], [xR, zC - 0.55], [xR, zC + 0.55], [xL, zC + 0.55]], prop: 'tablet', speed: 1.3 },
      { route: [[xR, zC + 0.6], [xM, zC + 0.6], [xM, zC + 2.1], [xL, zC + 2.1], [xL, zC + 0.6]], prop: 'folder', speed: 1.15 },
      { route: [[xM - 4.2, zC - 0.6], [xM - 4.2, zC - 2.3], [xM + 4.2, zC - 2.3], [xM + 4.2, zC - 0.6]], prop: 'box', speed: 1.05 },
      { route: [[xL + 2.4, zC + 0.65], [xR - 2.4, zC + 0.65], [xR - 2.4, zC - 0.65], [xL + 2.4, zC - 0.65]], prop: 'coffee', speed: 1.2 },
      { route: [[xR - 1.8, zC - 0.5], [xR - 1.8, zC + 1.8], [xM, zC + 1.8], [xM, zC - 0.5]], prop: 'tablet', speed: 1.25 },
      { route: [[xL + 1.8, zC + 0.5], [xL + 1.8, zC - 1.8], [xM + 3.2, zC - 1.8], [xM + 3.2, zC + 0.5]], prop: 'folder', speed: 1.12 },
    ];
  }, [halfW, corridorZ]);

  return (
    <group>
      {routes.map((r, i) => (
        <StaffMember
          key={`staff-${floorNo}-${i}`}
          route={r.route}
          base={base}
          seed={floorNo * 17 + i * 5 + 3}
          propKind={r.prop}
          speed={r.speed}
          reducedMotion={reducedMotion}
        />
      ))}
    </group>
  );
}

/** Grand conference/meeting table & lounge zone inside Floor 1 Executive HQ. */
function ExecutiveHall({ base, z, slabWidth }) {
  const tableX = 0;
  const tableZ = z + 2.95;
  return (
    <group>
      {/* Conference room carpet */}
      <mesh position={[tableX, base + 0.025, tableZ]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[Math.min(10.5, slabWidth * 0.44), 4.2]} />
        <meshStandardMaterial color="#27344d" roughness={0.95} />
      </mesh>
      {/* Large mahogany conference table */}
      <mesh position={[tableX, base + 0.76, tableZ]} castShadow receiveShadow>
        <boxGeometry args={[5.4, 0.09, 1.85]} />
        <meshStandardMaterial color="#5e3d28" roughness={0.45} metalness={0.08} />
      </mesh>
      {[-2.0, 2.0].map((lx) => (
        <mesh key={lx} position={[tableX + lx, base + 0.37, tableZ]} castShadow>
          <boxGeometry args={[0.18, 0.74, 1.2]} />
          <meshStandardMaterial color="#2c1d14" roughness={0.6} />
        </mesh>
      ))}
      {/* Chairs around conference table */}
      {[-1.8, -0.6, 0.6, 1.8].map((cx) => (
        <group key={`conf-c-${cx}`}>
          <mesh position={[tableX + cx, base + 0.44, tableZ - 1.22]} material={PM.chair} castShadow>
            <boxGeometry args={[0.48, 0.08, 0.48]} />
          </mesh>
          <mesh position={[tableX + cx, base + 0.72, tableZ - 1.42]} material={PM.chair} castShadow>
            <boxGeometry args={[0.46, 0.52, 0.06]} />
          </mesh>
          <mesh position={[tableX + cx, base + 0.44, tableZ + 1.22]} material={PM.chair} castShadow>
            <boxGeometry args={[0.48, 0.08, 0.48]} />
          </mesh>
          <mesh position={[tableX + cx, base + 0.72, tableZ + 1.42]} material={PM.chair} castShadow>
            <boxGeometry args={[0.46, 0.52, 0.06]} />
          </mesh>
        </group>
      ))}
      <SpriteLabel
        title="Executive Meeting Hall"
        subtitle="Boardroom & briefing space"
        accent="#fbbf24"
        position={[tableX, base + 2.35, tableZ]}
        width={2.9}
        interior
      />
      {/* Executive BrandBoard mounted visibly at the Floor 1 front entrance */}
      <BrandBoard position={[0, base + 3.4, z + 5.9]} width={7.2} height={3.2} />
    </group>
  );
}

function ProcFloor({
  floorData, floorNo, base, floorCount, view, activeRoomId, reducedMotion, onAgent, onRoom,
  onHover, onHoverOut, allowClick, onCabin, onBrain, pending,
}) {
  const rooms = floorData?.rooms || [];
  const compact = rooms.length > 0 && rooms.length <= 3;
  const compactCount = compact ? rooms.length : 0;
  // Only treat empty upper floors as open-plan studios; floors with assigned
  // department rooms always render their full room grid, desks, and agents.
  const openPlan = floorNo >= 2 && rooms.length === 0;
  const gridM = floorGridMetrics(rooms.length, compactCount);
  const corridorZ = compact ? COMPACT_ROW_Z : 0;
  const slabWidth = compact ? rooms.length * RW + (rooms.length - 1) * 0.16 + 0.64 : gridM.w + 0.8;
  const isExecHall = floorNo === 1 && !emptySafe(rooms);
  let slab;
  if (compact) {
    if (floorNo === 1) {
      // Extra front terrace space on Floor 1 for the Meeting Hall & BrandBoard.
      slab = { position: [0, base - 0.15, 3.2], args: [Math.max(slabWidth, 24), 0.3, RD + 6.8 + 0.56] };
    } else if (openPlan) {
      const z0 = -RD / 2 - 0.26;
      const z1 = COMPACT_FRONT_Z1 + 0.5;
      slab = { position: [0, base - 0.15, (z0 + z1) / 2], args: [slabWidth, 0.3, z1 - z0] };
    } else {
      slab = { position: [0, base - 0.15, 1.3], args: [slabWidth, 0.3, RD + 2.6 + 0.56] };
    }
  } else {
    slab = { position: [0, base - 0.15, 0], args: [gridM.w + 0.8, 0.3, gridM.d + 0.8] };
  }
  const emptyFloor = rooms.length === 0;
  return (
    <group>
      <mesh position={slab.position} material={PM.slab} castShadow receiveShadow>
        <boxGeometry args={slab.args} />
      </mesh>
      {!openPlan ? (
        <>
          <mesh position={[0, base + 0.012, corridorZ]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[slab.args[0] - 0.2, 2.5]} />
            <primitive object={PM.corridor} attach="material" />
          </mesh>
          <mesh position={[0, base + 0.03, corridorZ + 0.72]}>
            <boxGeometry args={[slab.args[0] - 3.4, 0.016, 0.07]} />
            <primitive object={PM.corridorLight} attach="material" />
          </mesh>
          <mesh position={[0, base + 0.03, corridorZ - 0.72]}>
            <boxGeometry args={[slab.args[0] - 3.4, 0.016, 0.07]} />
            <primitive object={PM.corridorLight} attach="material" />
          </mesh>
        </>
      ) : null}
      {isExecHall ? <ExecutiveHall base={base} z={corridorZ} slabWidth={slab.args[0]} /> : null}
      {openPlan ? (
        <>
          <SynthFloor
            floorData={floorData}
            floorNo={floorNo}
            base={base}
            floorCount={floorCount}
          />
          <SpriteLabel
            title="Open workspace"
            subtitle={`Floor ${floorNo} · open-plan studio`}
            accent="#7c6cf6"
            position={[0, base + 3.1, 0]}
            width={4.2}
            interior
          />
        </>
      ) : emptyFloor ? (
        <>
          <SynthFloor
            floorData={floorData}
            floorNo={floorNo}
            base={base}
            floorCount={floorCount}
          />
          <SpriteLabel
            title="Open workspace"
            subtitle={`Floor ${floorNo} · ready for new teams`}
            accent="#7c6cf6"
            position={[0, base + 3.1, 0]}
            width={4.2}
            interior
          />
        </>
      ) : (
        <>
          {rooms.map((room, i) => {
            const selected = view === 'room' && room.id === activeRoomId;
            const mode = view === 'room' ? (selected ? 'full' : 'shell') : 'lite';
            return (
              <ProcRoom
                key={room.id}
                room={room}
                index={i}
                floorNo={floorNo}
                base={base}
                mode={mode}
                selected={selected}
                hovered={false}
                compactCount={compactCount}
                totalRooms={rooms.length}
                onRoom={onRoom}
                onAgent={onAgent}
                onHover={onHover}
                onHoverOut={onHoverOut}
                allowClick={allowClick}
                reducedMotion={reducedMotion}
              />
            );
          })}
          {floorNo === 1 && (
            <ProcHubs
              base={base}
              z={corridorZ}
              spread={compact ? Math.min(4.6, slabWidth / 2 - 1.5) : 4.6}
              onCabin={onCabin}
              onBrain={onBrain}
              pending={pending}
              allowClick={allowClick}
              onHover={onHover}
              onHoverOut={onHoverOut}
            />
          )}
        </>
      )}
      {/* Autonomous non-controllable office workers carrying tablets/folders/boxes/coffee (6 per floor) */}
      <OfficeStaff
        base={base}
        floorNo={floorNo}
        halfW={slab.args[0] / 2}
        corridorZ={corridorZ}
        reducedMotion={reducedMotion}
      />
    </group>
  );
}

function emptySafe(arr) { return !Array.isArray(arr) || arr.length === 0; }

function ProcOffice({
  floors, selectedFloor, view, activeRoomId, reducedMotion, handlers,
  onAgent, onRoom, onCabin, onBrain, pending, totalAgents,
}) {
  const floorNo = floors.some((f) => f.number === selectedFloor) ? selectedFloor : floors[0]?.number || 1;
  const floorData = floors.find((f) => f.number === floorNo) || floors[0];
  const base = (floorNo - 1) * FLOOR_H;

  if (view === 'company') {
    return (
      <group>
        <Grounds />
        <ProcBuilding floors={floors} totalAgents={totalAgents} />
        <OrbitGuideProc
          floors={floors}
          selectedFloor={selectedFloor}
          view={view}
          handlers={handlers}
          onPick={onAgent}
        />
      </group>
    );
  }

  return (
    <group>
      <mesh position={[0, base - 0.34, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[170, 170]} />
        <primitive object={PM.ground} attach="material" />
      </mesh>
      <ProcFloor
        floorData={floorData}
        floorNo={floorNo}
        floorCount={floors.length}
        base={base}
        view={view}
        activeRoomId={activeRoomId}
        reducedMotion={reducedMotion}
        onAgent={onAgent}
        onRoom={onRoom}
        onHover={handlers.onHover}
        onHoverOut={handlers.onHoverOut}
        allowClick={handlers.allowClick}
        onCabin={onCabin}
        onBrain={onBrain}
        pending={pending}
      />
      <OrbitGuideProc
        floors={floors}
        selectedFloor={floorNo}
        view={view}
        handlers={handlers}
        onPick={onAgent}
      />
    </group>
  );
}

/* â”€â”€ Top-level scene â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

const Office3D = forwardRef(function Office3D(
  {
    summary, floors: floorsProp, view, selectedFloor, roomFocus, onAgent, onPossess, onRoom, onCabin, onBrain,
    onZoomLevel, reducedMotion, pending = 0, apiRef, onShellMode, onSharedRooms,
  },
  ref,
) {
  const pickCharacter = onPossess || onAgent;
  const layout = summary?.layout;
  const floors = useMemo(() => (floorsProp?.length ? floorsProp : (layout?.floors || [])), [floorsProp, layout]);
  const serverFloors = useMemo(() => floors.filter((f) => !f.synthetic), [floors]);
  const roomFocusId = roomFocus?.id || null;
  const rootRef = useRef();
  const cameraRef = useRef();
  const dragRef = useRef({ moved: false });

  const agents = useMemo(
    () => floors.flatMap((f) => f.rooms.flatMap((r) => r.desks)),
    [floors],
  );
  const totalAgents = agents.length;

  // Use the detailed real shell while the server's ground floor fits comfortably
  // in the physical team rooms; otherwise build the procedural office instead.
  // Extra (empty) upper floors do not disqualify the real shell.
  const mapping = useMemo(
    () => (layout && serverFloors.length === 1 && totalAgents <= REAL_MAX_AGENTS
      ? mapRealRooms(OFFICE_LAYOUT, serverFloors[0]?.rooms || [])
      : null),
    [layout, serverFloors, totalAgents],
  );
  const real = Boolean(mapping);

  const activeServerRoom = useMemo(() => {
    if (!roomFocusId || roomFocus?.floor !== selectedFloor) return null;
    const f = floors.find((x) => x.number === selectedFloor);
    return f?.rooms.find((r) => r.id === roomFocusId) || null;
  }, [roomFocusId, roomFocus?.floor, selectedFloor, floors]);

  const compactCount = useMemo(() => {
    if (real) return 0;
    const f = floors.find((x) => x.number === selectedFloor);
    const n = f?.rooms.length || 0;
    return n > 0 && n <= 3 ? n : 0;
  }, [real, floors, selectedFloor]);

  const cameraRoom = useMemo(() => {
    if (!roomFocusId) return null;
    if (real) {
      const m = activeServerRoom ? mapping?.mapped.find((x) => x.serverRoom.id === activeServerRoom.id) : null;
      if (m) {
        const b = m.bounds;
        return {
          key: `real:${activeServerRoom.id}`,
          cx: (b.x0 + b.x1) / 2,
          cz: (b.z0 + b.z1) / 2,
          w: b.x1 - b.x0,
          d: b.z1 - b.z0,
        };
      }
      // Blank compartments are visitable too — focus their physical bounds.
      const phys = OFFICE_LAYOUT.rooms.find((r) => r.id === roomFocusId);
      if (phys) {
        const b = phys.bounds;
        const center = OFFICE_LAYOUT.center || [15.5, 0, -11.6];
        return {
          key: `real-phys:${phys.id}`,
          cx: (b.x0 + b.x1) / 2 - center[0],
          cz: (b.z0 + b.z1) / 2 - center[2],
          w: b.x1 - b.x0,
          d: b.z1 - b.z0,
        };
      }
      return null;
    }
    if (!activeServerRoom) return null;
    const f = floors.find((x) => x.number === selectedFloor);
    const idx = f ? f.rooms.findIndex((r) => r.id === activeServerRoom.id) : -1;
    if (idx < 0) return null;
    const slot = roomSlot(idx, compactCount, f?.rooms?.length || 6);
    return {
      key: `proc:${selectedFloor}:${activeServerRoom.id}`,
      cx: slot.cx,
      cz: slot.cz,
      w: RW,
      d: RD,
    };
  }, [roomFocusId, activeServerRoom, real, mapping, floors, selectedFloor, compactCount]);

  const selectedPhysicalId = useMemo(() => {
    if (!real || !roomFocusId || activeServerRoom) return null;
    return OFFICE_LAYOUT.rooms.some((r) => r.id === roomFocusId) ? roomFocusId : null;
  }, [real, roomFocusId, activeServerRoom]);

  const usedPhysicalIds = useMemo(() => new Set(mapping?.used || []), [mapping]);
  const sharedRooms = useMemo(() => (real
    ? OFFICE_LAYOUT.rooms
      .filter((r) => !CORRIDOR_IDS.has(r.id) && !usedPhysicalIds.has(r.id))
      .map((r) => ({ id: r.id, name: r.name }))
    : []), [real, usedPhysicalIds]);

  const lastShellRef = useRef(null);
  useEffect(() => {
    const next = real ? 'real' : 'proc';
    if (lastShellRef.current === next) return;
    lastShellRef.current = next;
    onShellMode?.(next);
  }, [real, onShellMode]);
  const lastSharedKeyRef = useRef('');
  useEffect(() => {
    const key = sharedRooms.map((r) => r.id).join(',');
    if (lastSharedKeyRef.current === key) return;
    lastSharedKeyRef.current = key;
    onSharedRooms?.(sharedRooms);
  }, [sharedRooms, onSharedRooms]);

  const effectiveView = view === 'room' && cameraRoom ? 'room' : view === 'company' ? 'company' : 'floor';
  // The detailed shell shows floor 1 (and the whole-building view); synthetic
  // upper floors render as their own walkable floor scenes.
  const showReal = real && !(selectedFloor > 1 && effectiveView === 'floor');
  const facadeCompact = effectiveView === 'company' ? 0 : compactCount;
  const facadeFloorDist = useMemo(
    () => presetDistance(computePreset(showReal ? 'real' : 'proc', 'floor', selectedFloor, floors.length, null, showReal ? 0 : facadeCompact)),
    [showReal, selectedFloor, floors.length, facadeCompact],
  );

  const [shellAlways, setShellAlways] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  // Exposed on the imperative api so the parent can pin the full building shell;
  // keeping it here means it survives the apiRef replacement below.
  const api = useMemo(() => ({
    dolly: (factor) => cameraRef.current?.dolly(factor),
    rotate: (delta) => cameraRef.current?.rotate(delta),
    top: () => cameraRef.current?.top(),
    front: () => cameraRef.current?.front(),
    iso: () => cameraRef.current?.iso(),
    focusPoint: (x, y, z, dist) => cameraRef.current?.focusPoint(x, y, z, dist),
    reset: () => cameraRef.current?.reset(),
    company: () => cameraRef.current?.company(),
    shellAlways: setShellAlways,
    autoRotate: setAutoRotate,
  }), []);
  useImperativeHandle(ref, () => api, [api]);
  useEffect(() => {
    if (!apiRef) return undefined;
    apiRef.current = api;
    return () => { apiRef.current = null; };
  }, [apiRef, api]);

  const [tip, setTip] = useState(null);
  const handlers = useMemo(
    () => ({
      allowClick: () => !dragRef.current?.moved,
      onHover: (info, e) => {
        const root = rootRef.current;
        if (!root) return;
        const rect = root.getBoundingClientRect();
        const ne = e?.nativeEvent || e;
        const x = (ne?.clientX ?? rect.left + rect.width / 2) - rect.left;
        const y = (ne?.clientY ?? rect.top + rect.height / 2) - rect.top;
        setTip({ ...info, x: clamp(x, 12, Math.max(12, rect.width - 262)), y: clamp(y, 12, Math.max(12, rect.height - 74)) });
      },
      onHoverOut: () => setTip(null),
    }),
    [],
  );

  useEffect(() => { setTip(null); }, [view, selectedFloor, roomFocusId]);

  if (!layout) {
    return <div className="office-loading">Connecting to the office…</div>;
  }
  if (!floors.length) {
    return (
      <div className="office-empty">
        <div className="office-empty-card">
          <span className="office-empty-mark" aria-hidden="true">AI</span>
          <strong>The office is ready for its first instructor</strong>
          <p className="muted">Create an agent and its department room, desks and floor will appear here automatically.</p>
        </div>
      </div>
    );
  }

  const activeRoomId = activeServerRoom?.id || null;

  return (
    <div
      ref={rootRef}
      className="office3d-root"
      onPointerDownCapture={(e) => {
        if (document.activeElement && document.activeElement.tagName === 'INPUT') {
          document.activeElement.blur();
        }
        dragRef.current = { x: e.clientX, y: e.clientY, moved: false };
      }}
      onPointerMoveCapture={(e) => {
        const d = dragRef.current;
        if (!d || d.moved) return;
        if (Math.hypot(e.clientX - (d.x ?? e.clientX), e.clientY - (d.y ?? e.clientY)) > 6) d.moved = true;
      }}
    >
      <Canvas
        shadows
        dpr={[1, 1.75]}
        gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.02 }}
        camera={{ fov: 42, near: 0.1, far: 750, position: [0.4, 18.5, 21.5] }}
      >
        <color attach="background" args={['#0b1324']} />
        <fog attach="fog" args={['#0b1324', 76, 260]} />
        <ambientLight intensity={0.48} />
        <hemisphereLight args={['#eef4ff', '#283850', 1.15]} />
        <directionalLight
          position={[30, 58, 36]}
          intensity={2.45}
          color="#fff5e4"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.00035}
          shadow-normalBias={0.025}
          shadow-camera-left={-42}
          shadow-camera-right={42}
          shadow-camera-top={48}
          shadow-camera-bottom={-40}
          shadow-camera-near={1}
          shadow-camera-far={200}
        />
        <directionalLight position={[-26, 24, -22]} intensity={0.72} color="#b2cff8" />
        <pointLight position={[0.5, 3.2, 16]} intensity={6} distance={22} decay={2} color="#ffe0a3" />
        <Suspense fallback={null}>
          <Environment files={`${ASSETS}/hdri/studio_small_09_1k.hdr`} environmentIntensity={0.5} />
          <CameraRig
            ref={cameraRef}
            mode={showReal ? 'real' : 'proc'}
            view={effectiveView}
            floor={selectedFloor}
            floorCount={floors.length}
            roomBounds={cameraRoom}
            compactCount={compactCount}
            autoRotate={autoRotate}
            onUserInteract={() => setAutoRotate(false)}
          />
          {showReal ? (
            <>
              <Grounds />
              <RealOffice
                layout={OFFICE_LAYOUT}
                mapping={mapping}
                view={effectiveView}
                selectedRoomId={activeServerRoom?.id || null}
                selectedPhysicalId={selectedPhysicalId}
                reducedMotion={reducedMotion}
                handlers={handlers}
                onAgent={pickCharacter}
                onRoom={(room) => onRoom(room, 1)}
                onCabin={onCabin}
                onBrain={onBrain}
                pending={pending}
              />
              <SpriteLabel
                title="Edulari HQ"
                subtitle="Virtual campus · Floor 1"
                accent="#7c6cf6"
                position={[0.5, 6.6, 0.5]}
                width={5.2}
                visible={effectiveView === 'company'}
              />
            </>
          ) : (
            <ProcOffice
              floors={floors}
              selectedFloor={selectedFloor}
              view={effectiveView}
              activeRoomId={activeRoomId}
              reducedMotion={reducedMotion}
              handlers={handlers}
              onAgent={pickCharacter}
              onRoom={onRoom}
              onCabin={onCabin}
              onBrain={onBrain}
              pending={pending}
              totalAgents={totalAgents}
            />
          )}
          {effectiveView !== 'room' ? (
            <CondoFacade
              mode={showReal ? 'real' : 'proc'}
              floorCount={floors.length}
              compactCount={showReal ? 0 : facadeCompact}
              floorDist={facadeFloorDist}
              openPlan={!showReal && selectedFloor >= 2 && !(floors.find((f) => f.number === selectedFloor)?.rooms?.length)}
              always={shellAlways}
            />
          ) : null}
        </Suspense>
      </Canvas>
      {tip ? (
        <div className="office-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
          <strong>{tip.title}</strong>
          {tip.sub ? <span>{tip.sub}</span> : null}
        </div>
      ) : null}
    </div>
  );
});

export default Office3D;
