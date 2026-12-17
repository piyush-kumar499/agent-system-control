'use client';

import { STATE_COLORS } from '@/lib/office';

/** Lightweight SVG office used as no-WebGL / reduced-motion fallback and toggle. */
export default function Office2D({ summary, view, selectedFloor, roomFocus, onAgent, onRoom, query = '' }) {
  const floors = summary?.layout?.floors || [];
  let rooms = view === 'floor'
    ? (floors.find((f) => f.number === selectedFloor)?.rooms || [])
    : view === 'room' && roomFocus
      ? (floors.find((f) => f.number === roomFocus.floor)?.rooms.filter((r) => r.id === roomFocus.id)
        || floors.flatMap((f) => f.rooms))
      : floors.flatMap((f) => f.rooms);
  if (query) {
    const q = query.toLowerCase();
    rooms = rooms.map((r) => ({
      ...r,
      desks: r.desks.filter((d) => `${d.name} ${r.subject} ${d.state}`.toLowerCase().includes(q)),
    })).filter((r) => r.desks.length);
  }

  const detailed = view !== 'company' || Boolean(query);
  const cols = Math.max(1, Math.ceil(Math.sqrt(rooms.length || 1)));
  const cellW = 260;
  const cellH = 210;
  const width = cols * cellW + 40;
  const height = Math.ceil((rooms.length || 1) / cols) * cellH + 40;

  return (
    <div className="office-2d">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Office floor plan">
        <rect x="0" y="0" width={width} height={height} rx="16" fill="#0b1120" />
        {rooms.map((room, i) => {
          const x = 20 + (i % cols) * cellW;
          const y = 20 + Math.floor(i / cols) * cellH;
          const deskCols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(room.desks.length || 1))));
          return (
            <g key={room.id} onClick={() => onRoom(room)} style={{ cursor: 'pointer' }}>
              <rect x={x} y={y} width={cellW - 24} height={cellH - 24} rx="10" fill="#18233a" stroke="#2f3f63" />
              <text x={x + 12} y={y + 24} fill="#cbd5e1" fontSize="13" fontWeight="700">
                {room.name.length > 28 ? `${room.name.slice(0, 27)}…` : room.name}
              </text>
              <text x={x + 12} y={y + 42} fill="#64748b" fontSize="11">
                {room.desks.length} agents · Floor {room.floor}
              </text>
              {detailed ? room.desks.map((desk, j) => {
                const dx = x + 16 + (j % deskCols) * 52;
                const dy = y + 60 + Math.floor(j / deskCols) * 38;
                return (
                  <g key={desk.agentId} onClick={(e) => { e.stopPropagation(); onAgent(desk.agentId); }} style={{ cursor: 'pointer' }}>
                    <rect x={dx - 8} y={dy - 8} width="44" height="30" rx="5" fill="#233149" />
                    <circle cx={dx} cy={dy + 7} r="5" fill={STATE_COLORS[desk.state] || STATE_COLORS.idle} />
                    <text x={dx + 8} y={dy + 5} fill="#e2e8f0" fontSize="10">
                      {desk.name.length > 9 ? `${desk.name.slice(0, 8)}…` : desk.name}
                    </text>
                  </g>
                );
              }) : (
                <text x={x + 16} y={y + 76} fill="#94a3b8" fontSize="11">
                  {room.desks.filter((d) => d.state === 'working').length} working · {room.desks.filter((d) => d.state === 'error').length} errors
                </text>
              )}
            </g>
          );
        })}
        {!rooms.length && (
          <text x={width / 2} y={height / 2} fill="#64748b" fontSize="14" textAnchor="middle">
            No agents match this filter.
          </text>
        )}
      </svg>
    </div>
  );
}
