'use client';

/*
 * Possession scene: renders the walkable floor (real GLB shell or procedural
 * floor), moving doors, furniture, ambient characters and the controlled rig.
 */
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { CondoFacade, Grounds, PM, PartitionPanel, BrandBoard, SpriteLabel } from './Office3D';
import {
  AmbientSeatGlb, ParkedGlb, ParkedProc, ProcControlledActor, RealControlledActor,
} from './possessionActors';
import { SimCrowd, SimTick } from './possessionCrowd';
import ItemsLayer from './possessionItems';
import PlayerRig from './possessionRig';
import { REAL_CENTER } from './possessionWorld';

const ASSETS = '/office-assets';

/* ── Real building shell without its own door leaves ─────────────────── */

function RealShell() {
  const { scene } = useGLTF(`${ASSETS}/building/building-L1.glb`);
  const root = useMemo(() => {
    const clone = scene.clone(true);
    const mats = new Map();
    clone.traverse((node) => {
      if (node.name && node.name.startsWith('LEAF-D')) node.visible = false;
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
      // Glass stays click-through so characters inside rooms can be picked.
      if (node.material.transparent) node.raycast = () => null;
      node.castShadow = true;
      node.receiveShadow = true;
    });
    return clone;
  }, [scene]);
  return <primitive object={root} position={[-REAL_CENTER[0], 0, -REAL_CENTER[2]]} />;
}

/* ── Premium main entrance ───────────────────────────────────────────────
 * The GLB ships its own door leaves but no frame detail, and they read as a
 * blank slab up close. This builds the real portal instead: bronze jambs and
 * transom, two full-height glazed leaves, pull handles, a canopy, a signed
 * head band and a dark threshold runner. Frames stay raycast-disabled so
 * characters inside remain clickable through the glass.
 */
const ENT = {
  bronze: { color: '#8a6a3f', roughness: 0.34, metalness: 0.78 },
  bronzeDark: { color: '#5d4526', roughness: 0.42, metalness: 0.7 },
  glass: { color: '#b9d9ef', roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.26, depthWrite: false },
  stone: { color: '#cfc8bb', roughness: 0.86, metalness: 0.04 },
  runner: { color: '#2f3a4d', roughness: 0.7, metalness: 0.12 },
  sign: { color: '#f6efe2', roughness: 0.6, emissive: '#f4c47a', emissiveIntensity: 0.22 },
};

function EntrancePortal({ x, z, rotY = 0, width = 3.4, height = 2.9, canopy = true, leaves = true }) {
  const jamb = 0.17;
  const leafW = (width - jamb * 2) / 2 - 0.03;
  const canW = width + 1.5;
  return (
    <group position={[x, 0, z]} rotation={[0, rotY, 0]}>
      <mesh position={[0, -0.035, 0.42]} receiveShadow raycast={() => null}>
        <boxGeometry args={[width + 0.9, 0.07, 1.1]} />
        <meshStandardMaterial {...ENT.runner} />
      </mesh>
      <mesh position={[0, 0.012, 0.1]} receiveShadow raycast={() => null}>
        <boxGeometry args={[width, 0.03, 0.5]} />
        <meshStandardMaterial {...ENT.stone} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * (width / 2 - jamb / 2), (height - 0.34) / 2 + 0.18, 0]} castShadow raycast={() => null}>
            <boxGeometry args={[jamb, height - 0.34, 0.34]} />
            <meshStandardMaterial {...ENT.bronze} />
          </mesh>
          <mesh position={[side * (width / 2 - jamb - 0.1), 1.45, 0.04]} castShadow raycast={() => null}>
            <boxGeometry args={[0.09, height - 0.62, 0.2]} />
            <meshStandardMaterial {...ENT.glass} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, height - 0.16, 0]} castShadow raycast={() => null}>
        <boxGeometry args={[width, 0.32, 0.36]} />
        <meshStandardMaterial {...ENT.bronze} />
      </mesh>
      <mesh position={[0, height - 0.52, 0.02]} castShadow raycast={() => null}>
        <boxGeometry args={[width - jamb * 2, 0.09, 0.24]} />
        <meshStandardMaterial {...ENT.bronzeDark} />
      </mesh>
      {leaves ? [0, 1].map((i) => {
        const cx = (i === 0 ? -1 : 1) * (leafW / 2 + 0.035);
        return (
          <group key={i} position={[cx, 0, 0.02]}>
            <mesh position={[0, 1.16, 0]} raycast={() => null}>
              <boxGeometry args={[leafW, height - 0.62, 0.05]} />
              <meshStandardMaterial {...ENT.glass} />
            </mesh>
            {[-1, 1].map((s) => (
              <mesh key={s} position={[s * (leafW / 2 - 0.035), 1.16, 0.01]} castShadow raycast={() => null}>
                <boxGeometry args={[0.07, height - 0.6, 0.11]} />
                <meshStandardMaterial {...ENT.bronzeDark} />
              </mesh>
            ))}
            <mesh position={[0, 0.16, 0.01]} castShadow raycast={() => null}>
              <boxGeometry args={[leafW, 0.3, 0.11]} />
              <meshStandardMaterial {...ENT.bronzeDark} />
            </mesh>
            <mesh position={[0, height - 0.34, 0.01]} castShadow raycast={() => null}>
              <boxGeometry args={[leafW, 0.07, 0.11]} />
              <meshStandardMaterial {...ENT.bronzeDark} />
            </mesh>
            {/* vertical pull handle, on the meeting stile */}
            <mesh position={[i === 0 ? leafW / 2 - 0.14 : -leafW / 2 + 0.14, 1.05, 0.13]} castShadow raycast={() => null}>
              <cylinderGeometry args={[0.028, 0.028, 0.95, 12]} />
              <meshStandardMaterial color="#c9a15e" roughness={0.3} metalness={0.85} />
            </mesh>
            {[0.62, 1.48].map((hy) => (
              <mesh key={hy} position={[i === 0 ? leafW / 2 - 0.1 : -leafW / 2 + 0.1, hy, 0.07]} raycast={() => null}>
                <boxGeometry args={[0.11, 0.035, 0.09]} />
                <meshStandardMaterial {...ENT.bronze} />
              </mesh>
            ))}
          </group>
        );
      }) : null}
      {canopy ? (
        <group>
          <mesh position={[0, height + 0.08, 0.86]} castShadow raycast={() => null}>
            <boxGeometry args={[canW, 0.16, 1.9]} />
            <meshStandardMaterial {...ENT.stone} />
          </mesh>
          <mesh position={[0, height - 0.02, 1.78]} castShadow raycast={() => null}>
            <boxGeometry args={[canW, 0.1, 0.12]} />
            <meshStandardMaterial {...ENT.bronze} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * (canW / 2 - 0.22), height - 0.5, 1.7]} raycast={() => null}>
              <cylinderGeometry args={[0.02, 0.02, 0.96, 8]} />
              <meshStandardMaterial {...ENT.bronzeDark} />
            </mesh>
          ))}
          <mesh position={[0, height + 0.42, 0.2]} raycast={() => null}>
            <boxGeometry args={[canW * 0.62, 0.42, 0.16]} />
            <meshStandardMaterial {...ENT.sign} />
          </mesh>
        </group>
      ) : null}
      {[-1, 1].map((s) => (
        <mesh key={`lamp${s}`} position={[s * (width / 2 + 0.42), 2.5, 0.16]} raycast={() => null}>
          <boxGeometry args={[0.1, 0.34, 0.12]} />
          <meshStandardMaterial color="#ffe6b8" emissive="#ffcf87" emissiveIntensity={0.9} />
        </mesh>
      ))}
    </group>
  );
}

function GateApron() {
  return (
    <group>
      <mesh position={[-1.5, -0.17, 13.4]} receiveShadow>
        <boxGeometry args={[7.2, 0.34, 6.4]} />
        <meshStandardMaterial color="#2b3c5c" roughness={0.9} />
      </mesh>
      <mesh position={[-1.5, -0.16, 16.8]} receiveShadow>
        <boxGeometry args={[3.4, 0.34, 3.0]} />
        <meshStandardMaterial color="#33476b" roughness={0.9} />
      </mesh>
    </group>
  );
}

function ProcGround({ baseY }) {
  return (
    <mesh position={[0, baseY - 0.34, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[170, 170]} />
      <primitive object={PM.ground} attach="material" />
    </mesh>
  );
}

function ProcFloorShell({ world }) {
  const slab = world.slab;
  const cx = (slab.x0 + slab.x1) / 2;
  const cz = (slab.z0 + slab.z1) / 2;
  const w = slab.x1 - slab.x0;
  const d = slab.z1 - slab.z0;
  const cor = world.corridor || { z0: -1.38, z1: 1.38 };
  const corC = (cor.z0 + cor.z1) / 2;
  const corD = Math.max(1.6, cor.z1 - cor.z0 + 0.5);
  const apronZ0 = slab.z1 - 0.05;
  const apronZ1 = (world.gate?.z ?? slab.z1 + 3) + 1.6;
  const apronD = Math.max(0.5, apronZ1 - apronZ0);
  const apronW = Math.min(w - 0.2, 9);
  return (
    <group>
      <mesh position={[cx, -0.15, cz]} material={PM.slab} castShadow receiveShadow>
        <boxGeometry args={[w, 0.3, d]} />
      </mesh>
      <mesh position={[0, -0.17, (apronZ0 + apronZ1) / 2]} receiveShadow>
        <boxGeometry args={[apronW, 0.34, apronD]} />
        <meshStandardMaterial color="#2b3c5c" roughness={0.9} />
      </mesh>
      {!world.openPlan ? (
        <mesh position={[cx, 0.012, corC]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[Math.max(1, w - 0.3), corD]} />
          <primitive object={PM.corridor} attach="material" />
        </mesh>
      ) : null}
      {world.walls.map((wall, i) => {
        const ww = Math.max(0.04, wall.x1 - wall.x0);
        const wd = Math.max(0.04, wall.z1 - wall.z0);
        const h = wall.h || 2.6;
        return (
          <mesh
            key={`w${i}`}
            position={[(wall.x0 + wall.x1) / 2, h / 2, (wall.z0 + wall.z1) / 2]}
            material={wall.glass ? PM.glassA : PM.wall}
            castShadow={!wall.glass}
            receiveShadow
          >
            <boxGeometry args={[ww, h, wd]} />
          </mesh>
        );
      })}
      {(world.partitions || []).map((p, i) => (
        <PartitionPanel key={`p${i}`} p={p} elev={0} />
      ))}
    </group>
  );
}

/* ── Sliding glass door panels animated from rt.doorOpen ─────────────── */

function Door({ door, index, rt }) {
  const left = useRef();
  const right = useRef();
  useFrame(() => {
    const o = rt.current.doorOpen?.[index] || 0;
    const slide = Math.max(0, Math.min(1, o)) * (door.w / 2 - 0.03);
    if (door.axis === 'x') {
      if (left.current) left.current.position.x = -slide;
      if (right.current) right.current.position.x = slide;
    } else {
      if (left.current) left.current.position.z = -slide;
      if (right.current) right.current.position.z = slide;
    }
  });
  const half = door.w / 2;
  const ph = door.h || 2.15;
  const pw = half - 0.04;
  const panel = (side, ref) => (
    <group
      ref={ref}
      position={door.axis === 'x' ? [side * half / 2, 0, 0] : [0, 0, side * half / 2]}
    >
      <mesh position={[0, ph / 2, 0]} castShadow raycast={() => null}>
        <boxGeometry args={door.axis === 'x' ? [pw, ph, 0.055] : [0.055, ph, pw]} />
        <meshStandardMaterial color="#9cc6e3" transparent opacity={0.3} roughness={0.12} metalness={0.45} depthWrite={false} />
      </mesh>
      <mesh position={[door.axis === 'x' ? side * (pw / 2 - 0.03) : 0, ph / 2, door.axis === 'z' ? side * (pw / 2 - 0.03) : 0]} castShadow>
        <boxGeometry args={door.axis === 'x' ? [0.055, ph, 0.075] : [0.075, ph, 0.055]} />
        <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.5} />
      </mesh>
      <mesh position={[0, ph - 0.03, 0]}>
        <boxGeometry args={door.axis === 'x' ? [pw, 0.06, 0.075] : [0.075, 0.06, pw]} />
        <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.5} />
      </mesh>
    </group>
  );
  return (
    <group position={[door.x, 0, door.z]}>
      {panel(-1, left)}
      {panel(1, right)}
    </group>
  );
}

function Doors({ doors, rt }) {
  if (!doors?.length) return null;
  return (
    <group>
      {doors.map((d, i) => <Door key={i} door={d} index={i} rt={rt} />)}
      {/* The procedural floors draw their leaves without a frame; give the main
          entrance a proper portal so it never reads as a blank slab. */}
      {doors.map((d, i) => (d.exterior ? (
        <EntrancePortal
          key={`ent${i}`}
          x={d.x}
          z={d.z + 0.06}
          width={d.w + 0.75}
          height={(d.h || 2.2) + 0.72}
          canopy={false}
        />
      ) : null))}
    </group>
  );
}

function PickWrap({ id, onPick, children }) {
  if (!onPick) return children;
  return (
    <group
      onClick={(e) => {
        e.stopPropagation();
        onPick(id);
      }}
    >
      {children}
    </group>
  );
}

/* ── Stairwell (visual steps + direction label) ─────────────────────────── */

function StairMesh({ zone }) {
  const v = zone.visual;
  if (!v) return null; // The real shell already carries its own GLB staircase.
  const { x, z, w, depth, steps } = v;
  const front = z + depth / 2;
  const run = depth / Math.max(1, steps);
  const rise = 0.3;
  if (zone.dir === 'down') {
    // A stairwell opening: dark well with step edges descending out of sight.
    return (
      <group>
        <mesh position={[x, 0.025, z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[w, depth]} />
          <meshStandardMaterial color="#1d2638" roughness={0.85} />
        </mesh>
        {Array.from({ length: Math.min(4, steps) }).map((_, i) => (
          <mesh key={i} position={[x, 0.036, front - run * (i + 0.5)]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[w - 0.08, run * 0.34]} />
            <meshStandardMaterial color={i % 2 ? '#4b5a75' : '#3b4a63'} roughness={0.7} />
          </mesh>
        ))}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[x + side * (w / 2 + 0.04), 0.55, z]} castShadow>
            <boxGeometry args={[0.07, 1.1, depth]} />
            <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.35} />
          </mesh>
        ))}
        <mesh position={[x, 0.045, z]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w * 0.72, depth * 0.42]} />
          <meshBasicMaterial color="#a78bfa" transparent opacity={0.55} depthWrite={false} />
        </mesh>
      </group>
    );
  }
  const topY = steps * rise;
  return (
    <group>
      {Array.from({ length: steps }).map((_, i) => (
        <mesh
          key={i}
          position={[x, ((i + 1) * rise) / 2, front - run * (i + 0.5)]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[w, (i + 1) * rise, run + 0.02]} />
          <meshStandardMaterial color={i % 2 ? '#7d8798' : '#8b95a7'} roughness={0.7} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[x + side * (w / 2 + 0.05), topY / 2, z]} castShadow>
          <boxGeometry args={[0.08, topY, depth]} />
          <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.35} />
        </mesh>
      ))}
      <mesh position={[x, topY + 0.035, z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w * 0.64, depth * 0.56]} />
        <meshBasicMaterial color="#fbbf24" transparent opacity={0.72} depthWrite={false} />
      </mesh>
    </group>
  );
}

function StairsLayer({ world }) {
  const stairs = world.stairs || [];
  if (!stairs.length) return null;
  return (
    <group>
      {stairs.map((s) => {
        const labelY = s.visual ? Math.max(2.25, s.visual.steps * 0.3 + 0.95) : 3.2;
        const labelZ = s.labelZ ?? s.visual?.z ?? s.z;
        return (
          <group key={s.id}>
            <StairMesh zone={s} />
            <SpriteLabel
              title={s.dir === 'up' ? 'Stairs up' : 'Stairs down'}
              subtitle={`Floor ${s.to}`}
              accent="#fbbf24"
              position={[s.x, labelY, labelZ]}
              width={1.25}
              hideWithin={4.6}
              minScreenDist={12}
            />
          </group>
        );
      })}
    </group>
  );
}

function BrandForWorld({ world }) {
  if (world.floor !== 1) return null;
  return world.shell === 'real' ? (
    <BrandBoard position={[0, 4.9, 11.82]} width={7.4} height={3.7} />
  ) : (
    <BrandBoard position={[0, 4.95, (world.slab?.z1 ?? 12.3) - 0.22]} width={7.8} height={3.9} />
  );
}

/* Full building exterior around the possessed floor. The shell always exists
 * (no distance pop-in) but turns to a faint ghost while the camera is inside
 * the floor box, so an inside-HQ view stays readable. */
function ShellFacade({ world, floor, expose, baseY }) {
  const camera = useThree((s) => s.camera);
  const strength = useRef(1);
  const dims = useMemo(() => {
    const b = world.bounds || { x0: -16, x1: 16, z0: -9, z1: 9 };
    const pad = 0.5;
    const x0 = b.x0 - pad;
    const x1 = b.x1 + pad;
    const z0 = b.z0 - pad;
    const z1 = b.z1 + pad;
    return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
  }, [world]);

  useFrame(() => {
    const p = camera.position;
    const inside = p.x > dims.cx - dims.w / 2 && p.x < dims.cx + dims.w / 2
      && p.z > dims.cz - dims.d / 2 && p.z < dims.cz + dims.d / 2;
    const want = expose && !inside ? 1 : 0.26;
    strength.current += (want - strength.current) * 0.12;
  });

  if (!expose) return null;
  return (
    <group position={[0, baseY, 0]}>
      <CondoFacade
        mode={world.shell || 'proc'}
        floorCount={floor || 1}
        compactCount={world.compactCount || 0}
        openPlan={Boolean(world.openPlan)}
        always
        strength={strength}
        dimsOverride={dims}
      />
    </group>
  );
}

/* ── Scene contents ───────────────────────────────────────────────────── */

function SceneContents({
  floor, world, items, blockers, agents, activeChar, spawn, inputRef, rt, poseRef,
  camMode, arrange, selectedId, parkedHere, parkedIds, guidePose, reducedMotion, switchMode,
  onPickCharacter, onSelfClick, onCommitItem, onSelectItem, onStatus, onHint, onHover, occupiedChairs,
  onStairs, sim, liveRef, walkCmdRef, onArrive, exterior,
}) {
  const baseY = world.baseY || 0;
  const worldShell = world.shell || 'proc';
  const itemsMap = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const agentsById = useMemo(() => new Map((agents || []).map((a) => [a.agentId, a])), [agents]);
  const ambientExclude = useMemo(() => {
    const s = new Set(parkedIds || []);
    if (activeChar?.id && activeChar.id !== 'guide') s.add(activeChar.id);
    return s;
  }, [parkedIds, activeChar]);

  const seedRef = useRef(false);
  useEffect(() => {
    if (!seedRef.current) seedRef.current = true;
  }, []);

  const showGuide = activeChar?.id !== 'guide' && guidePose && guidePose.floor === floor;
  const pick = arrange ? null : onPickCharacter;

  return (
    <>
      {worldShell === 'real' ? (
        <>
          <Grounds />
          <RealShell />
          <GateApron />
          <EntrancePortal x={-1.5} z={0.13 - REAL_CENTER[2] + 0.05} width={2.3} height={2.94} />
        </>
      ) : (
        <ProcGround baseY={baseY} />
      )}

      <group position={[0, baseY, 0]}>
        {worldShell === 'proc' ? <ProcFloorShell world={world} /> : null}
        <ShellFacade world={world} floor={floor} expose={exterior} baseY={0} />
        <Doors doors={world.doors || []} rt={rt} />
        <ItemsLayer
          world={world}
          items={items}
          baseY={baseY}
          arrange={arrange}
          selectedId={selectedId}
          onSelect={onSelectItem}
          onCommit={onCommitItem}
          onHover={onHover}
        />
        <StairsLayer world={world} />
        <BrandForWorld world={world} />
      </group>

      {/* Other characters parked on this floor (and the guide at its gate). */}
      {parkedHere.map((entry) => (
        <PickWrap key={entry.id} id={entry.id} onPick={pick}>
          {worldShell === 'real' ? (
            <ParkedGlb id={entry.id} pose={entry.pose} baseY={baseY} char={entry.char} reducedMotion={reducedMotion} />
          ) : (
            <ParkedProc id={entry.id} pose={entry.pose} baseY={baseY} char={entry.char} />
          )}
        </PickWrap>
      ))}
      {showGuide ? (
        <PickWrap id="guide" onPick={pick}>
          {worldShell === 'real' ? (
            <ParkedGlb
              id="guide"
              pose={guidePose}
              baseY={baseY}
              char={{ name: 'Office Guide', isGuide: true }}
              reducedMotion={reducedMotion}
            />
          ) : (
            <ParkedProc
              id="guide"
              pose={guidePose}
              baseY={baseY}
              char={{ name: 'Office Guide', isGuide: true }}
            />
          )}
        </PickWrap>
      ) : null}

      {/* Ambient office population. */}
      {worldShell === 'real' ? (
        world.seats.map((seat) => {
          if (ambientExclude.has(seat.agentId)) return null;
          const agent = agentsById.get(seat.agentId);
          if (!agent) return null;
          return (
            <AmbientSeatGlb
              key={seat.agentId}
              agent={agent}
              seat={seat}
              baseY={baseY}
              reducedMotion={reducedMotion}
              onPick={pick}
            />
          );
        })
      ) : (
        <>
          <SimTick sim={sim} reducedMotion={reducedMotion} />
          <SimCrowd
            sim={sim}
            baseY={baseY}
            reducedMotion={reducedMotion}
            switchMode={!arrange}
            onPick={onPickCharacter}
            liveRef={liveRef}
          />
        </>
      )}

      {/* The character being controlled (remounted per character so the new
          model's animation clips always start cleanly). */}
      {worldShell === 'real' ? (
        <RealControlledActor
          key={`real-${activeChar?.id || 'none'}`}
          rt={rt}
          baseY={baseY}
          camMode={camMode}
          char={activeChar}
          onSelfClick={onSelfClick}
          reducedMotion={reducedMotion}
          arrange={arrange}
        />
      ) : (
        <ProcControlledActor
          key={`proc-${activeChar?.id || 'none'}`}
          rt={rt}
          baseY={baseY}
          camMode={camMode}
          char={activeChar}
          onSelfClick={onSelfClick}
          reducedMotion={reducedMotion}
          arrange={arrange}
        />
      )}

      <PlayerRig
        rt={rt}
        floor={floor}
        world={world}
        itemsMap={itemsMap}
        blockers={blockers}
        bounds={world.bounds}
        inputRef={inputRef}
        camMode={camMode}
        arrange={arrange}
        baseY={baseY}
        spawn={spawn}
        onStatus={onStatus}
        onHint={onHint}
        poseRef={poseRef}
        occupiedChairs={occupiedChairs}
        onStairs={onStairs}
        reducedMotion={reducedMotion}
        walkCmdRef={walkCmdRef}
        onArrive={onArrive}
      />
    </>
  );
}

export default function PossessionScene(props) {
  const rtRef = useRef(null);
  if (!rtRef.current) {
    rtRef.current = {
      x: props.spawn.x, z: props.spawn.z, floor: props.floor, heading: props.spawn.heading,
      camYaw: props.spawn.heading, camPitch: 0.2, moving: false, running: false, turnTimer: 0,
      seatedItemId: null, speed: 0, doorOpen: [], forceDoor: null, seen: { sit: 0, interact: 0 },
    };
  }
  const rt = rtRef;
  const { spawn } = props;

  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.0,
      }}
      camera={{ fov: 46, near: 0.08, far: 750, position: [spawn.x, 3.2, spawn.z + 6] }}
      onPointerMissed={() => {
        if (props.arrange) props.onSelectItem?.(null);
      }}
    >
      <color attach="background" args={['#091120']} />
      <fog attach="fog" args={['#091120', 64, 250]} />
      <ambientLight intensity={0.52} />
      <hemisphereLight args={['#e6efff', '#27364d', 1.05]} />
      <directionalLight
        position={[26, 48, 30]}
        intensity={2.1}
        color="#fff4e2"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-camera-left={-36}
        shadow-camera-right={36}
        shadow-camera-top={42}
        shadow-camera-bottom={-34}
        shadow-camera-near={1}
        shadow-camera-far={180}
      />
      <directionalLight position={[-22, 20, -18]} intensity={0.7} color="#a8c8f5" />
      <pointLight position={[spawn.x, 3.2, spawn.z]} intensity={18} distance={14} decay={2} color="#ffe4c4" />
      <Suspense fallback={null}>
        <Environment files={`${ASSETS}/hdri/studio_small_09_1k.hdr`} environmentIntensity={0.52} />
        <SceneContents {...props} rt={rt} />
      </Suspense>
    </Canvas>
  );
}
