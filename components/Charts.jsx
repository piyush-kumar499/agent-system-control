'use client';

import { useId, useMemo } from 'react';

function toneColor(value, thresholds) {
  if (!Array.isArray(thresholds) || !thresholds.length) return 'var(--ui-brand)';
  for (const entry of thresholds) {
    if (entry.min !== undefined && value >= entry.min) return entry.color;
    if (entry.max !== undefined && value <= entry.max) return entry.color;
  }
  return thresholds[thresholds.length - 1]?.color || 'var(--ui-brand)';
}

function formatTick(value, formatter) {
  if (typeof formatter === 'function') return formatter(value);
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  if (Math.abs(n) < 0.1 && n !== 0) return n.toFixed(3);
  if (Math.abs(n) < 1 && n !== 0) return n.toFixed(2);
  return Math.round(n).toString();
}

export function TrendChart({
  points = [],
  height = 190,
  valueKey = 'value',
  thresholds,
  color = 'var(--ui-brand)',
  fill = true,
  live = false,
  label = 'Trend chart',
  formatValue,
  formatTick: tickFormatter,
  minValue,
  maxValue,
  xLabelKey = 'at',
  formatX,
  emptyText = 'No data yet',
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const clean = useMemo(
    () =>
      (Array.isArray(points) ? points : [])
        .map((point) => {
          const raw = point && typeof point === 'object' ? point[valueKey] : point;
          const n = Number(raw);
          return {
            ...(point && typeof point === 'object' ? point : { value: raw }),
            value: Number.isFinite(n) ? n : null,
            xLabel: point && typeof point === 'object' ? point[xLabelKey] : '',
          };
        })
        .filter((point) => point.value !== null),
    [points, valueKey, xLabelKey],
  );

  if (!clean.length) {
    return (
      <div className="trend-empty" style={{ minHeight: height }}>
        <span>{emptyText}</span>
      </div>
    );
  }

  const W = 680;
  const padLeft = 38;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 26;
  const plotW = W - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const values = clean.map((point) => point.value);
  const dataMin = values.length ? Math.min(...values) : 0;
  const dataMax = values.length ? Math.max(...values) : 1;
  const lo = minValue !== undefined ? Number(minValue) : Math.min(dataMin, 0);
  const hi = maxValue !== undefined ? Number(maxValue) : dataMax === lo ? lo + 1 : dataMax;
  const span = hi - lo || 1;

  const coords = clean.map((point, index) => {
    const x = padLeft + (clean.length === 1 ? plotW / 2 : (index / (clean.length - 1)) * plotW);
    const y = padTop + (1 - (point.value - lo) / span) * plotH;
    return { ...point, x, y };
  });

  const areaPath =
    coords.length > 1
      ? `M ${coords[0].x} ${padTop + plotH} ` +
        coords.map((point) => `L ${point.x} ${point.y}`).join(' ') +
        ` L ${coords[coords.length - 1].x} ${padTop + plotH} Z`
      : '';
  const linePath = coords.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
  const first = coords[0];
  const last = coords[coords.length - 1];
  const gridLines = [0, 0.25, 0.5, 0.75, 1];
  const xTicks = coords.length > 1 ? [coords[0], coords[Math.floor((coords.length - 1) / 2)], last] : [last];
  const animKey = `${coords.length}:${Math.round(first.x)}:${last.x}:${Math.round(last.y)}:${String(last.xLabel || '')}`;
  const hasThresholds = Array.isArray(thresholds) && thresholds.length > 0;
  const resolveColor = (value, point) => {
    if (hasThresholds) return toneColor(value, thresholds);
    return typeof color === 'function' ? color(value, point) : color;
  };
  const segmentColor = (a, b) => {
    if (!hasThresholds) return typeof color === 'function' ? color(b.value, b) : color;
    return toneColor((a.value + b.value) / 2, thresholds);
  };
  const lastColor = resolveColor(last.value, last);

  return (
    <div className={`trend-chart${live ? ' is-live' : ''}`} style={{ '--trend-h': `${height}px` }}>
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} preserveAspectRatio="none">
        <defs>
          <linearGradient id={`area-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={typeof color === 'function' ? 'var(--ui-brand)' : color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={typeof color === 'function' ? 'var(--ui-brand)' : color} stopOpacity="0.015" />
          </linearGradient>
          <linearGradient id={`fade-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fff" stopOpacity="0" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>

        {gridLines.map((ratio) => {
          const y = padTop + ratio * plotH;
          return (
            <g key={ratio}>
              <line x1={padLeft} y1={y} x2={W - padRight} y2={y} className="trend-grid" />
              <text x={padLeft - 7} y={y + 3.5} textAnchor="end" className="trend-tick">
                {formatTick(hi - ratio * span, tickFormatter)}
              </text>
            </g>
          );
        })}

        {fill && areaPath ? <path d={areaPath} fill={`url(#area-${uid})`} className="trend-area" /> : null}

        {coords.length > 1 ? (
          <g key={animKey} className="trend-lines">
            {coords.slice(1).map((point, index) => {
              const prev = coords[index];
              const colorValue = segmentColor(prev, point);
              return (
                <path
                  key={`${index}-${Math.round(point.x)}`}
                  d={`M ${prev.x} ${prev.y} L ${point.x} ${point.y}`}
                  fill="none"
                  stroke={colorValue}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength="1"
                  className="trend-segment"
                  style={{ animationDelay: `${Math.min(520, index * 7)}ms` }}
                />
              );
            })}
          </g>
        ) : null}

        {coords.length === 1 ? (
          <path d={linePath} fill="none" stroke={lastColor} strokeWidth="2.4" />
        ) : null}

        {coords.map((point, index) => {
          const pointColor = resolveColor(point.value, point);
          const show = coords.length <= 40 || index === 0 || index === coords.length - 1 || index % Math.ceil(coords.length / 24) === 0;
          if (!show) return null;
          return (
            <circle key={`dot-${index}`} cx={point.x} cy={point.y} r={coords.length > 60 ? 1.6 : 2.2} fill={pointColor} className="trend-dot">
              <title>
                {`${formatX ? formatX(point) : point.xLabel || ''} — ${formatValue ? formatValue(point.value, point) : formatTick(point.value, tickFormatter)}`}
              </title>
            </circle>
          );
        })}

        {live ? (
          <>
            <line x1={padLeft} y1={padTop} x2={padLeft} y2={padTop + plotH} className="trend-scan" />
            <circle cx={last.x} cy={last.y} r="4" fill={lastColor} className="trend-live-dot" />
            <circle cx={last.x} cy={last.y} r="4" fill="none" stroke={lastColor} strokeWidth="1.5" className="trend-live-ring" />
          </>
        ) : (
          <circle cx={last.x} cy={last.y} r="3" fill={lastColor} className="trend-dot" />
        )}

        {xTicks.map((point, index) => (
          <text
            key={`x-${index}`}
            x={point.x}
            y={height - 7}
            textAnchor={index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle'}
            className="trend-tick"
          >
            {formatX ? formatX(point) : point.xLabel ? String(point.xLabel).slice(11, 16) || String(point.xLabel) : ''}
          </text>
        ))}
      </svg>
    </div>
  );
}

export function Sparkline({ points = [], valueKey = 'value', height = 48, color = 'var(--ui-brand)', thresholds, label = 'Sparkline' }) {
  const clean = (points || [])
    .map((point) => Number(point && typeof point === 'object' ? point[valueKey] : point))
    .filter((value) => Number.isFinite(value));
  if (!clean.length) return null;
  const W = 160;
  const pad = 6;
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const coords = clean.map((value, index) => ({
    value,
    x: pad + (clean.length === 1 ? (W - pad * 2) / 2 : (index / (clean.length - 1)) * (W - pad * 2)),
    y: pad + (1 - (value - min) / span) * (height - pad * 2),
  }));
  const d = coords.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
  const stroke = Array.isArray(thresholds) && thresholds.length ? toneColor(clean[clean.length - 1], thresholds) : color;
  return (
    <svg className="sparkline" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} preserveAspectRatio="none">
      <path d={d} fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" pathLength="1" className="trend-segment" />
    </svg>
  );
}

export function MetricRing({ value = 0, max = 100, label = '', color, size = 76, note = '' }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, Number(value) / max)) : 0;
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const stroke = color || (pct >= 0.8 ? '#10b981' : pct >= 0.5 ? '#f59e0b' : '#e11d48');
  return (
    <div className="metric-ring" title={note || label}>
      <svg viewBox="0 0 76 76" width={size} height={size} role="img" aria-label={label || 'Metric ring'}>
        <circle cx="38" cy="38" r={radius} fill="none" stroke="rgba(15,23,42,.08)" strokeWidth="7" />
        <circle
          cx="38"
          cy="38"
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${circumference}`}
          strokeDashoffset={`${circumference * (1 - pct)}`}
          transform="rotate(-90 38 38)"
          className="metric-ring-value"
        />
        <text x="38" y="41" textAnchor="middle" className="metric-ring-text">
          {Math.round(pct * 100)}%
        </text>
      </svg>
    </div>
  );
}
