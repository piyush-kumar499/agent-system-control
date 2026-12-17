'use client';

/*
 * Real-asset 3D office.
 *
 * All models are self-hosted under /office-assets (MIT / CC0 — see credits).
 * Nothing is fetched from a third-party host at runtime.
 */
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Html, Lightformer, OrbitControls, useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { STATE_COLORS, STATE_LABELS } from '@/lib/office';

const ASSETS = '/office-assets';
const AVATARS = ['ch-architect', 'ch-designer', 'ch-qa', 'ch-ceo'];

function avatarFor(id) {
  let hash = 0;
  for (const ch of String(id)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATARS[hash % AVATARS.length];
}

function clipFor(state) {
  if (state === 'working') return 'type_fast';
  if (state === 'error') return 'surprised';
  if (state === 'waiting') return 'sit';
  if (state === 'disabled') return 'sit';
  return 'sit';
}

function brighten(root) {
  root.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    node.material = node.material.clone();
    if (node.material.color) {
      node.material.emissive = node.material.color.clone().multiplyScalar(0.9);
      node.material.emissiveIntensity = 1.2;
    }
    node.castShadow = true;
    node.receiveShadow = true;
  });
  return root;
}

function Model({ url, position, rotation, scale = 1, castShadow = true }) {
  const { scene } = useGLTF(url);
  const cloned = useMemo(() => brighten(scene.clone(true)), [scene]);
  return <primitive object={cloned} position={position} rotation={rotation} scale={scale} castShadow={castShadow} receiveShadow />;
}

/** A real animated character that walks in, sits down and works. */
function AgentAvatar({ agent, position, onAgent, reducedMotion }) {
  const ref = useRef();
  const group = useRef();
  const { scene, animations } = useGLTF(`${ASSETS}/characters/${avatarFor(agent.agentId)}.glb`);
  const cloned = useMemo(() => cloneSkinned(scene), [scene]);
  useEffect(() => {
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    box.getSize(size);
    const max = Math.max(size.x, size.y, size.z);
    if (max > 0 && Number.isFinite(max)) {
      const scale = 1.7 / max;
      cloned.scale.setScalar(scale);
      cloned.position.y = -box.min.y * scale;
    }
    cloned.updateMatrixWorld(true);
  }, [cloned]);
  const { actions } = useAnimations(animations, ref);
  const arrived = useRef(reducedMotion);
  const t = useRef(0);

  useEffect(() => {
    const active = actions[clipFor(agent.state)];
    if (!active) return;
    active.reset().fadeIn(0.3).play();
    return () => active.fadeOut(0.3);
  }, [agent.state, actions]);

  useFrame((_, delta) => {
    if (!group.current) return;
    t.current += delta;
    if (!arrived.current) {
      const from = new THREE.Vector3(0, 0, 6.5);
      const to = new THREE.Vector3(...position);
      const p = Math.min(1, t.current / 1.8);
      group.current.position.lerpVectors(from, to, p);
      group.current.rotation.y = Math.PI;
      if (p >= 1) {
        arrived.current = true;
        group.current.position.copy(to);
        group.current.rotation.y = 0;
      }
    } else if (!reducedMotion && agent.state === 'working') {
      group.current.position.y = Math.sin(t.current * 6) * 0.006;
    }
  });

  return (
    <group ref={group} position={position} onClick={(e) => { e.stopPropagation(); onAgent(agent.agentId); }}>
      <primitive object={cloned} ref={ref} />
      {/* visible stylised body — the GLB may not dequantize on every renderer */}
      <mesh position={[0, 0.5, 0]} castShadow>
        <capsuleGeometry args={[0.36, 0.65, 6, 12]} />
        <meshStandardMaterial color={STATE_COLORS[agent.state] || '#93a4bf'} emissive={STATE_COLORS[agent.state] || '#93a4bf'} emissiveIntensity={0.45} />
      </mesh>
      <mesh position={[0, 1.12, 0]} castShadow>
        <sphereGeometry args={[0.22, 18, 18]} />
        <meshStandardMaterial color="#f1d5b5" emissive="#f1d5b5" emissiveIntensity={0.3} />
      </mesh>
      <mesh position={[0, 0.62, 0.3]}>
        <boxGeometry args={[0.34, 0.22, 0.04]} />
        <meshStandardMaterial color="#0b1220" emissive={STATE_COLORS[agent.state] || '#4f8cff'} emissiveIntensity={agent.state === 'working' ? 1.1 : 0.3} />
      </mesh>
      <mesh position={[0, 1.5, 0]} onClick={(e) => { e.stopPropagation(); onAgent(agent.agentId); }}>
        <sphereGeometry args={[0.07, 12, 12]} />
        <meshBasicMaterial color={STATE_COLORS[agent.state] || STATE_COLORS.idle} />
      </mesh>
      {(agent.state === 'working' || agent.state === 'waiting' || agent.state === 'error') && (
        <Html position={[0, 2.15, 0]} center distanceFactor={9}>
          <div className={`office-bubble office-bubble--${agent.state}`}>
            {agent.currentTask || STATE_LABELS[agent.state]}
          </div>
        </Html>
      )}
      <Html position={[0, 2.35, 0]} center distanceFactor={11}>
        <div className={`office-agent-chip office-agent-chip--${agent.state}`} onClick={() => onAgent(agent.agentId)}>
          <span className="chip-avatar">{agent.name.slice(0, 1).toUpperCase()}</span>
          <span className="chip-name">{agent.name}</span>
          <span className="chip-dot" />
        </div>
      </Html>
    </group>
  );
}

function DeskSet({ agent, position, rotation = [0, 0, 0], onAgent, reducedMotion }) {
  return (
    <group position={position} rotation={rotation}>
      <Model url={`${ASSETS}/furniture/desk.glb`} position={[0, 0, 0]} />
      <Model url={`${ASSETS}/furniture/chair.glb`} position={[0, 0, 0.85]} rotation={[0, Math.PI, 0]} />
      <Model url={`${ASSETS}/furniture/plant_small.glb`} position={[0.85, 0, -0.35]} />
      <group position={[0, 0, 0.72]}>
        <AgentAvatar agent={agent} position={[0, 0, 0]} onAgent={onAgent} reducedMotion={reducedMotion} />
      </group>
    </group>
  );
}

function Room({ room, position, detailed, onAgent, onRoom, reducedMotion, highlighted }) {
  const width = Math.max(4.5, Math.ceil(Math.sqrt(room.desks.length || 1)) * 2.4);
  const depth = Math.max(4.2, Math.ceil((room.desks.length || 1) / Math.ceil(Math.sqrt(room.desks.length || 1))) * 2.4);
  const cols = Math.max(1, Math.ceil(Math.sqrt(room.desks.length || 1)));

  if (!detailed) {
    return (
      <group position={position} onClick={(e) => { e.stopPropagation(); onRoom(room); }}>
        <mesh receiveShadow>
          <boxGeometry args={[width, 0.25, depth]} />
          <meshStandardMaterial color={highlighted ? '#3b4a72' : '#24314e'} />
        </mesh>
        <mesh position={[0, 0.45, 0]}>
          <boxGeometry args={[width * 0.8, 0.6, depth * 0.7]} />
          <meshStandardMaterial color={highlighted ? '#6d5bd0' : '#334266'} emissive={highlighted ? '#6d5bd0' : '#000000'} emissiveIntensity={0.4} />
        </mesh>
        <Html position={[0, 1.6, 0]} center distanceFactor={14}>
          <button type="button" className="office-room-sign" onClick={() => onRoom(room)}>
            {room.name}<span>{room.desks.length} agents</span>
          </button>
        </Html>
      </group>
    );
  }

  return (
    <group position={position}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial color="#2f4166" emissive="#1c2942" emissiveIntensity={0.7} roughness={0.9} />
      </mesh>
      {/* back and side glass walls */}
      <mesh position={[0, 1.3, -depth / 2]}>
        <boxGeometry args={[width, 2.6, 0.1]} />
        <meshStandardMaterial color="#536ba0" emissive="#2c3d66" emissiveIntensity={0.6} transparent opacity={0.7} roughness={0.15} metalness={0.25} />
      </mesh>
      <mesh position={[-width / 2, 1.3, 0]}>
        <boxGeometry args={[0.1, 2.6, depth]} />
        <meshStandardMaterial color="#3b4f78" transparent opacity={0.5} />
      </mesh>
      <mesh position={[0, 2.62, -depth / 2]}>
        <boxGeometry args={[width, 0.08, 0.14]} />
        <meshStandardMaterial color="#7c6cf6" emissive="#7c6cf6" emissiveIntensity={0.8} />
      </mesh>
      <Model url={`${ASSETS}/furniture/whiteboard.glb`} position={[-width / 2 + 0.7, 0, -depth / 2 + 0.4]} />
      <Model url={`${ASSETS}/furniture/plant_large.glb`} position={[width / 2 - 0.5, 0, -depth / 2 + 0.5]} />
      <Html position={[0, 2.95, -depth / 2]} center distanceFactor={11}>
        <button type="button" className="office-room-sign" onClick={() => onRoom(room)}>
          {room.name}<span>{room.desks.length} agents</span>
        </button>
      </Html>
      {room.desks.map((agent, i) => (
        <DeskSet
          key={agent.agentId}
          agent={agent}
          position={[(i % cols) * 2.3 - ((cols - 1) * 2.3) / 2, 0, Math.floor(i / cols) * 2.3 - 0.7]}
          onAgent={onAgent}
          reducedMotion={reducedMotion}
        />
      ))}
    </group>
  );
}

function Entrance({ pending, onCabin }) {
  const left = useRef();
  const right = useRef();
  useFrame(() => {
    if (!left.current || !right.current) return;
    left.current.rotation.y = THREE.MathUtils.lerp(left.current.rotation.y, -0.85, 0.04);
    right.current.rotation.y = THREE.MathUtils.lerp(right.current.rotation.y, 0.85, 0.04);
  });
  return (
    <group position={[0, 0, 7]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[7, 3]} />
        <meshStandardMaterial color="#202c45" />
      </mesh>
      <Model url={`${ASSETS}/furniture/reception_desk.glb`} position={[-2.2, 0, 0.6]} />
      <mesh position={[0, 1.6, -1.45]}>
        <boxGeometry args={[4.2, 3.2, 0.2]} />
        <meshStandardMaterial color="#111a2c" />
      </mesh>
      <mesh ref={left} position={[-1.05, 1.5, -1.33]}>
        <boxGeometry args={[2.1, 3, 0.12]} />
        <meshStandardMaterial color="#324260" metalness={0.4} roughness={0.35} />
      </mesh>
      <mesh ref={right} position={[1.05, 1.5, -1.33]}>
        <boxGeometry args={[2.1, 3, 0.12]} />
        <meshStandardMaterial color="#324260" metalness={0.4} roughness={0.35} />
      </mesh>
      <mesh position={[0, 3.3, -1.45]}>
        <boxGeometry args={[4.6, 0.12, 0.3]} />
        <meshStandardMaterial color="#7c6cf6" emissive="#7c6cf6" emissiveIntensity={1} />
      </mesh>
      <Html position={[0, 3.75, -1.45]} center distanceFactor={12}>
        <div className="office-hub-label">Edulari · AI Instructor Headquarters</div>
      </Html>
      <group position={[3.4, 0, 0.6]} onClick={(e) => { e.stopPropagation(); onCabin(); }}>
        <Model url={`${ASSETS}/furniture/desk_exec.glb`} position={[0, 0, 0]} />
        <Model url={`${ASSETS}/furniture/chair.glb`} position={[0, 0, 0.9]} rotation={[0, Math.PI, 0]} />
        {pending > 0 && (
          <mesh position={[0, 1.6, 0]}>
            <sphereGeometry args={[0.16, 16, 16]} />
            <meshStandardMaterial color="#f87171" emissive="#f87171" emissiveIntensity={1.2} />
          </mesh>
        )}
        <Html position={[0, 2.1, 0]} center distanceFactor={12}>
          <button type="button" className="office-hub-label" onClick={onCabin}>
            Command cabin{pending > 0 ? ` · ${pending} waiting` : ''}
          </button>
        </Html>
      </group>
    </group>
  );
}

function Brain({ position, pulsing, onClick }) {
  const core = useRef();
  useFrame(({ clock }) => {
    if (core.current && pulsing) core.current.rotation.y = clock.elapsedTime * 0.5;
  });
  return (
    <group position={position} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <mesh ref={core}>
        <icosahedronGeometry args={[0.5, 2]} />
        <meshStandardMaterial color="#7c6cf6" emissive="#7c6cf6" emissiveIntensity={1} metalness={0.3} roughness={0.2} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.8, 0.86, 48]} />
        <meshBasicMaterial color="#a5b4fc" transparent opacity={0.7} side={THREE.DoubleSide} />
      </mesh>
      {position && <Html position={[0, 1.2, 0]} center distanceFactor={12}>
        <button type="button" className="office-hub-label" onClick={onClick}>Shared Brain</button>
      </Html>}
    </group>
  );
}

function FlowLines({ rooms, working }) {
  const refs = useRef([]);
  useFrame(({ clock }) => {
    if (!working) return;
    refs.current.forEach((m, i) => {
      if (m) m.material.opacity = 0.25 + Math.abs(Math.sin(clock.elapsedTime * 2 + i)) * 0.5;
    });
  });
  return rooms.map((room, i) => (
    <mesh key={room.id} ref={(el) => { refs.current[i] = el; }} position={[room._x / 2, 0.02, room._z / 2]}>
      <boxGeometry args={[Math.max(0.02, Math.abs(room._x)), 0.01, Math.max(0.02, Math.abs(room._z))]} />
      <meshBasicMaterial color="#7c6cf6" transparent opacity={0.3} />
    </mesh>
  ));
}

function CameraRig({ view, reducedMotion, real, focus }) {
  const { camera } = useThree();
  const target = useMemo(() => {
    if (real) {
      const o = Math.max(0, focus[0]), z = focus[2];
      if (view === 'room') return [o, 5, z + 7];
      if (view === 'floor') return [o, 7, z + 10];
      return [o, 12, z + 17];
    }
    if (view === 'room') return [0, 5, 8];
    if (view === 'floor') return [0, 8, 11];
    return [0, 12, 16];
  }, [view, real]);
  const frames = useRef(0);
  useEffect(() => { frames.current = reducedMotion ? 1 : 45; }, [view, reducedMotion]);
  useFrame(() => {
    if (frames.current <= 0) return;
    const goal = new THREE.Vector3(...target);
    if (reducedMotion || frames.current === 1) camera.position.copy(goal);
    else camera.position.lerp(goal, 0.1);
    const look = real ? new THREE.Vector3(focus[0], 0, focus[2]) : new THREE.Vector3(0, 0, 0);
    camera.lookAt(look);
    frames.current -= 1;
  });
  return <OrbitControls makeDefault target={real ? [focus[0], 0, focus[2]] : [0, 0, 0]} enableDamping={!reducedMotion} minDistance={4} maxDistance={70} maxPolarAngle={Math.PI / 2.1} />;
}

function assignSeats(layout, agents) {
  const bySubject = new Map();
  for (const agent of agents) {
    if (!bySubject.has(agent.subject)) bySubject.set(agent.subject, []);
    bySubject.get(agent.subject).push(agent);
  }
  const used = new Set();
  const result = [];
  for (const [subject, members] of [...bySubject.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const room = layout.rooms.find((r) => r.seats.length >= members.length && !used.has(r.id))
      || layout.rooms.find((r) => !used.has(r.id));
    if (!room) continue;
    used.add(room.id);
    members.forEach((agent, i) => result.push({ agent, room, seat: room.seats[i % room.seats.length] }));
  }
  return { result, rooms: [...used].map((id) => layout.rooms.find((r) => r.id === id)) };
}

function RealOffice({ layout, agents, reducedMotion, onAgent, onRoom, onBrain, pending }) {
  const assignments = useMemo(() => assignSeats(layout, agents), [agents, layout]);

  return (
    <group position={[-layout.center[0], 0, -layout.center[2]]}>
      <Model url={`${ASSETS}/building/building-L1.glb`} position={[0, 0, 0]} />
      {assignments.rooms.map((room) => (
        <group key={room.id}>
          <pointLight position={[room.center[0], 2.6, room.center[1]]} intensity={18} distance={12} color="#fef3c7" />
          <Html position={[room.center[0], 3.5, room.center[1]]} center distanceFactor={16}>
            <button type="button" className="office-room-sign" onClick={() => onRoom({ ...room, name: room.name, desks: assignments.result.filter((a) => a.room.id === room.id).map((a) => a.agent) })}>
              {room.name}<span>{assignments.result.filter((a) => a.room.id === room.id).length} agents</span>
            </button>
          </Html>
        </group>
      ))}
      {assignments.result.map(({ agent, seat }) => (
        <AgentAvatar
          key={agent.agentId}
          agent={agent}
          position={[seat[0], 0.8, seat[1]]}
          onAgent={onAgent}
          reducedMotion={reducedMotion}
        />
      ))}
      <Brain position={[layout.rooms.find((r) => r.id === 'L1-LOBBY')?.center?.[0] ?? 4, 0.9, layout.rooms.find((r) => r.id === 'L1-LOBBY')?.center?.[1] ?? -4]} pulsing={Boolean(agents.some((a) => a.state === 'working'))} onClick={onBrain} />
      {pending > 0 && <mesh position={[26, 1.8, -4]}><sphereGeometry args={[0.18, 16, 16]} /><meshStandardMaterial color="#f87171" emissive="#f87171" emissiveIntensity={1.2} /></mesh>}
    </group>
  );
}

function Scene(props) {
  const { summary, view, selectedFloor, reducedMotion, onAgent, onRoom, onCabin, onBrain } = props;
  const [layout, setLayout] = useState(null);
  useEffect(() => {
    fetch(`${ASSETS}/layout.json`).then((r) => r.json()).then(setLayout).catch(() => setLayout(null));
  }, []);
  const floors = summary?.layout?.floors || [];
  const rooms = view === 'floor'
    ? (floors.find((f) => f.number === selectedFloor)?.rooms || [])
    : floors.flatMap((f) => f.rooms);
  const agents = floors.flatMap((f) => f.rooms.flatMap((r) => r.desks));
  const seatCount = layout?.rooms.reduce((sum, r) => sum + r.seats.length, 0) || 0;
  const useReal = Boolean(layout && agents.length > 0 && agents.length <= seatCount);
  const focus = useMemo(() => {
    if (!useReal || !layout) return [0, 0, 0];
    const { result } = assignSeats(layout, agents);
    if (!result.length) return [0, 0, 0];
    const x = result.reduce((s, a) => s + a.seat[0], 0) / result.length - layout.center[0];
    const z = result.reduce((s, a) => s + a.seat[1], 0) / result.length - layout.center[2];
    return [Number(x.toFixed(2)), 0, Number(z.toFixed(2))];
  }, [useReal, layout, agents]);
  const detailed = view !== 'company';
  const cols = Math.max(1, Math.ceil(Math.sqrt(rooms.length || 1)));
  const spread = detailed ? 6.4 : 5.2;
  const placed = rooms.map((room, i) => ({
    ...room,
    _x: ((i % cols) - (cols - 1) / 2) * spread,
    _z: (Math.floor(i / cols) - (Math.ceil(rooms.length / cols) - 1) / 2) * spread - 2,
  }));

  return (
    <>
      <color attach="background" args={['#080c16']} />
      <fog attach="fog" args={['#080c16', 28, 85]} />
      <Environment resolution={256}>
        <Lightformer form="rect" intensity={5} color="#ffffff" position={[0, 6, -8]} scale={[14, 8, 1]} />
        <Lightformer form="rect" intensity={3} color="#c7d2fe" position={[-7, 3, 0]} rotation-y={Math.PI / 2} scale={[12, 4, 1]} />
        <Lightformer form="rect" intensity={3} color="#c7d2fe" position={[7, 3, 0]} rotation-y={-Math.PI / 2} scale={[12, 4, 1]} />
        <Lightformer form="rect" intensity={2} color="#fde68a" position={[0, 8, 6]} rotation-x={Math.PI / 2} scale={[12, 8, 1]} />
      </Environment>
      <ambientLight intensity={3} />
      <hemisphereLight args={['#e0e7ff', '#334155', 3]} />
      <directionalLight position={[10, 18, 10]} intensity={5} castShadow shadow-mapSize={[2048, 2048]} />
      <pointLight position={[0, 7, 0]} intensity={60} distance={32} color="#c7d2fe" />
      <CameraRig view={view} reducedMotion={reducedMotion} real={useReal} focus={focus} />
      {useReal ? (
        <RealOffice
          layout={layout}
          agents={agents}
          view={view}
          reducedMotion={reducedMotion}
          onAgent={onAgent}
          onRoom={onRoom}
          onBrain={onBrain}
          pending={summary?.counters?.pendingApprovals || 0}
        />
      ) : (
        <>
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[90, 90]} />
            <meshStandardMaterial color="#0d1423" roughness={1} />
          </mesh>
          <ContactShadows position={[0, 0, 0]} opacity={0.5} scale={50} blur={2.5} far={14} />
          <Entrance pending={summary?.counters?.pendingApprovals || 0} onCabin={onCabin} />
          <Brain position={[0, 0.9, 0]} pulsing={Boolean(summary?.counters?.working)} onClick={onBrain} />
          <FlowLines rooms={placed} working={Boolean(summary?.counters?.working)} />
          {placed.map((room) => (
            <group key={room.id}>
              <pointLight position={[room._x, 3.2, room._z]} intensity={12} distance={9} color="#f8fafc" />
              <Room
                room={room}
                position={[room._x, 0, room._z]}
                detailed={detailed}
                onAgent={onAgent}
                onRoom={onRoom}
                reducedMotion={reducedMotion}
                highlighted={room.desks.some((d) => d.state === 'error' || d.state === 'waiting')}
              />
            </group>
          ))}
        </>
      )}
    </>
  );
}

export default function Office3D(props) {
  return (
    <Canvas shadows dpr={[1, 1.75]} camera={{ position: [0, 8, 11], fov: 42 }} gl={{ antialias: true, toneMapping: THREE.NoToneMapping }}>
      <Suspense fallback={null}>
        <Scene {...props} />
      </Suspense>
    </Canvas>
  );
}

useGLTF.preload(`${ASSETS}/furniture/desk.glb`);
useGLTF.preload(`${ASSETS}/furniture/chair.glb`);
useGLTF.preload(`${ASSETS}/characters/ch-architect.glb`);
