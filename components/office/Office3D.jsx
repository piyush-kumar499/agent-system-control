'use client';

import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Html, OrbitControls, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { STATE_COLORS, STATE_LABELS } from '@/lib/office';

const PALETTE = {
  floor: '#131a2a',
  wall: '#1d2942',
  trim: '#2f3f63',
  desk: '#273550',
  monitor: '#0b1220',
  plant: '#22c55e',
  brain: '#7c6cf6',
  cabin: '#f0b429',
};

function Character({ state, position = [0, 0, 0] }) {
  const arm = useRef();
  const color = STATE_COLORS[state] || STATE_COLORS.idle;
  useFrame(({ clock }) => {
    if (!arm.current) return;
    const active = state === 'working';
    arm.current.rotation.x = active ? -0.5 + Math.sin(clock.elapsedTime * 9) * 0.18 : -0.15;
  });
  return (
    <group position={position}>
      <mesh position={[0, 0.34, 0]} castShadow>
        <capsuleGeometry args={[0.17, 0.28, 6, 12]} />
        <meshStandardMaterial color={color} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.72, 0]} castShadow>
        <sphereGeometry args={[0.16, 20, 20]} />
        <meshStandardMaterial color="#e9d5c2" roughness={0.7} />
      </mesh>
      <mesh ref={arm} position={[0.18, 0.42, 0.12]}>
        <capsuleGeometry args={[0.05, 0.22, 4, 8]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <ringGeometry args={[0.24, 0.3, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.75} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function Desk({ desk, position, onAgent, reducedMotion }) {
  const [x, , z] = position;
  const glow = STATE_COLORS[desk.state] || STATE_COLORS.idle;
  return (
    <group position={position}>
      <RoundedBox args={[1.1, 0.06, 0.6]} radius={0.04} smoothness={3} position={[0, 0.45, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={PALETTE.desk} roughness={0.6} />
      </RoundedBox>
      <mesh position={[0, 0.22, 0]} castShadow>
        <boxGeometry args={[0.08, 0.44, 0.08]} />
        <meshStandardMaterial color="#1a2438" />
      </mesh>
      <mesh position={[0, 0.72, -0.12]} castShadow>
        <boxGeometry args={[0.5, 0.34, 0.05]} />
        <meshStandardMaterial color={PALETTE.monitor} emissive={glow} emissiveIntensity={desk.state === 'working' ? 0.7 : 0.16} />
      </mesh>
      <mesh position={[0, 0.5, -0.12]}>
        <boxGeometry args={[0.22, 0.02, 0.12]} />
        <meshStandardMaterial color="#334155" />
      </mesh>
      <group onClick={(e) => { e.stopPropagation(); onAgent(desk.agentId); }}>
        <Character state={desk.state} position={[0, 0, 0.36]} />
      </group>
      {(desk.state === 'working' || desk.state === 'waiting' || desk.state === 'error') && (
        <Html position={[0, 1.3, 0.36]} center distanceFactor={7} occlude={false}>
          <div className={`office-bubble office-bubble--${desk.state}${reducedMotion ? ' still' : ''}`}>
            {desk.currentTask || STATE_LABELS[desk.state] || desk.state}
          </div>
        </Html>
      )}
      <Html position={[0, 0.02, 0.62]} center distanceFactor={9} occlude={false}>
        <button type="button" className="office-desk-tag" onClick={() => onAgent(desk.agentId)}>
          {desk.name}
        </button>
      </Html>
      <mesh position={[x === 0 ? -0.7 : 0.7, 0.2, z > 0 ? -0.5 : 0.5]}>
        <cylinderGeometry args={[0.1, 0.14, 0.4, 10]} />
        <meshStandardMaterial color="#7c5c40" />
      </mesh>
      <mesh position={[x === 0 ? -0.7 : 0.7, 0.52, z > 0 ? -0.5 : 0.5]}>
        <sphereGeometry args={[0.24, 12, 12]} />
        <meshStandardMaterial color={PALETTE.plant} roughness={0.8} />
      </mesh>
    </group>
  );
}

function Room({ room, position, onAgent, onRoom, detailed, reducedMotion, highlighted }) {
  const count = room.desks.length;
  const width = Math.max(3.6, Math.ceil(Math.sqrt(count)) * 1.5);
  const depth = Math.max(3.2, Math.ceil(count / Math.ceil(Math.sqrt(count))) * 1.5);
  if (!detailed) {
    return (
      <group position={position} onClick={(e) => { e.stopPropagation(); onRoom(room); }}>
        <RoundedBox args={[width, 0.9, depth]} radius={0.12} smoothness={3} position={[0, 0.45, 0]}>
          <meshStandardMaterial color={highlighted ? '#334266' : PALETTE.wall} emissive={highlighted ? '#6d5bd0' : '#000000'} emissiveIntensity={0.35} />
        </RoundedBox>
        <Html position={[0, 1.4, 0]} center distanceFactor={14}>
          <button type="button" className="office-room-sign" onClick={() => onRoom(room)}>
            {room.name}<span>{count} agents</span>
          </button>
        </Html>
      </group>
    );
  }
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
  return (
    <group position={position}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, 0, 0]}>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial color={PALETTE.floor} roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.5, -depth / 2]} receiveShadow>
        <boxGeometry args={[width, 1, 0.12]} />
        <meshStandardMaterial color={PALETTE.wall} />
      </mesh>
      <mesh position={[-width / 2, 0.5, 0]} receiveShadow>
        <boxGeometry args={[0.12, 1, depth]} />
        <meshStandardMaterial color={PALETTE.wall} />
      </mesh>
      <Html position={[0, 1.35, -depth / 2]} center distanceFactor={10}>
        <button type="button" className="office-room-sign" onClick={() => onRoom(room)}>
          {room.name}<span>{count} agents</span>
        </button>
      </Html>
      {room.desks.map((desk, i) => (
        <Desk
          key={desk.agentId}
          desk={desk}
          position={[(i % cols) * 1.5 - ((cols - 1) * 1.5) / 2, 0, Math.floor(i / cols) * 1.5 - 0.4]}
          onAgent={onAgent}
          reducedMotion={reducedMotion}
        />
      ))}
    </group>
  );
}

function Brain({ position, pulsing, onClick }) {
  const core = useRef();
  useFrame(({ clock }) => {
    if (core.current && pulsing && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      core.current.rotation.y = clock.elapsedTime * 0.6;
    }
  });
  return (
    <group position={position} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <mesh ref={core}>
        <icosahedronGeometry args={[0.55, 1]} />
        <meshStandardMaterial color={PALETTE.brain} emissive={PALETTE.brain} emissiveIntensity={0.9} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.8, 0.88, 48]} />
        <meshBasicMaterial color={PALETTE.brain} transparent opacity={0.6} side={THREE.DoubleSide} />
      </mesh>
      <Html position={[0, 1.1, 0]} center distanceFactor={12}>
        <button type="button" className="office-hub-label" onClick={onClick}>Shared Brain</button>
      </Html>
    </group>
  );
}

function Cabin({ position, pending, onClick }) {
  return (
    <group position={position} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <RoundedBox args={[1.6, 0.1, 1]} radius={0.05} smoothness={3} position={[0, 0.5, 0]}>
        <meshStandardMaterial color={PALETTE.cabin} emissive={PALETTE.cabin} emissiveIntensity={0.18} />
      </RoundedBox>
      <mesh position={[0, 0.25, 0]}>
        <boxGeometry args={[0.1, 0.5, 0.1]} />
        <meshStandardMaterial color="#7c5c40" />
      </mesh>
      {pending > 0 && (
        <mesh position={[0, 1.15, 0]}>
          <sphereGeometry args={[0.14 + Math.min(pending, 10) * 0.01, 16, 16]} />
          <meshStandardMaterial color="#f87171" emissive="#f87171" emissiveIntensity={1} />
        </mesh>
      )}
      <Html position={[0, 1.5, 0]} center distanceFactor={12}>
        <button type="button" className="office-hub-label" onClick={onClick}>
          Command cabin{pending > 0 ? ` · ${pending} waiting` : ''}
        </button>
      </Html>
    </group>
  );
}

function CameraRig({ view, reducedMotion }) {
  const { camera } = useThree();
  const target = useMemo(() => {
    if (view === 'room') return [0, 5, 8];
    if (view === 'floor') return [0, 12, 16];
    return [0, 22, 26];
  }, [view]);
  const frames = useRef(0);
  useEffect(() => {
    frames.current = reducedMotion ? 1 : 40;
  }, [view, reducedMotion]);
  useFrame(() => {
    if (frames.current <= 0) return;
    const goal = new THREE.Vector3(...target);
    if (reducedMotion || frames.current === 1) camera.position.copy(goal);
    else camera.position.lerp(goal, 0.12);
    camera.lookAt(0, 0, 0);
    frames.current -= 1;
  });
  useFrame(() => {}); // keeps the rig mounted even when idle
  return (
    <OrbitControls
      makeDefault
      target={[0, 0, 0]}
      enableDamping={!reducedMotion}
      maxPolarAngle={Math.PI / 2.1}
      minDistance={4}
      maxDistance={60}
      onChange={() => { frames.current = 0; }}
    />
  );
}

function Scene({ summary, view, selectedFloor, reducedMotion, onAgent, onRoom, onCabin, onBrain }) {
  const floors = summary?.layout?.floors || [];
  const rooms = view === 'floor'
    ? (floors.find((f) => f.number === selectedFloor)?.rooms || [])
    : floors.flatMap((f) => f.rooms);
  const detailed = view === 'floor' || view === 'room';
  const shown = view === 'room' ? rooms.slice(0, 6) : rooms;
  const cols = Math.max(1, Math.ceil(Math.sqrt(shown.length)));
  const spread = detailed ? 5.5 : 4.2;

  return (
    <>
      <color attach="background" args={['#080c16']} />
      <fog attach="fog" args={['#080c16', 20, 70]} />
      <ambientLight intensity={0.65} />
      <directionalLight position={[8, 14, 6]} intensity={1.5} castShadow shadow-mapSize={[1024, 1024]} />
      <pointLight position={[0, 6, 0]} intensity={12} distance={22} color="#6d5bd0" />
      <CameraRig view={view} reducedMotion={reducedMotion} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[80, 80]} />
        <meshStandardMaterial color="#0b1120" roughness={1} />
      </mesh>
      <ContactShadows position={[0, 0, 0]} opacity={0.45} scale={40} blur={2.5} far={12} />
      <Brain position={[0, 0.9, 0]} pulsing={Boolean(summary?.counters?.working)} onClick={onBrain} />
      <Cabin position={[3.4, 0, 0]} pending={summary?.counters?.pendingApprovals || 0} onClick={onCabin} />
      {shown.map((room, i) => (
        <Room
          key={room.id}
          room={room}
          position={[
            ((i % cols) - (cols - 1) / 2) * spread,
            0,
            (Math.floor(i / cols) - (Math.ceil(shown.length / cols) - 1) / 2) * spread,
          ]}
          onAgent={onAgent}
          onRoom={onRoom}
          detailed={detailed}
          highlighted={room.desks.some((d) => d.state === 'error' || d.state === 'waiting')}
          reducedMotion={reducedMotion}
        />
      ))}
    </>
  );
}

export default function Office3D(props) {
  return (
    <Canvas shadows dpr={[1, 1.75]} camera={{ position: [0, 22, 26], fov: 45 }} gl={{ antialias: true }}>
      <Scene {...props} />
    </Canvas>
  );
}
