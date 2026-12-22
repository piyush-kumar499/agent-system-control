'use client';

import { useEffect, useState } from 'react';
import { company } from '@/lib/api';

/*
 * Har data page ke liye ek hi time filter: Today / Last 7 days / Monthly /
 * Total. Filter page par dikhta hai, numbers server stats se aate hain
 * (IST din ke hisaab se), aur list bhi usi range mein filter hoti hai.
 */
export const RANGES = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 days' },
  { key: 'month', label: 'Monthly' },
  { key: 'total', label: 'Total' },
];

export function rangeStartMs(range) {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const day = ist.toISOString().slice(0, 10);
  if (range === 'today') return new Date(`${day}T00:00:00.000+05:30`).getTime();
  if (range === '7d') {
    const start = new Date(`${day}T00:00:00.000+05:30`);
    start.setUTCDate(start.getUTCDate() - 6);
    return start.getTime();
  }
  if (range === 'month') return new Date(`${day.slice(0, 7)}-01T00:00:00.000+05:30`).getTime();
  return 0;
}

export function inRange(value, range) {
  if (range === 'total' || !value) return true;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? true : time >= rangeStartMs(range);
}

export function useRangeStats(initial = 'today') {
  const [range, setRange] = useState(initial);
  const [stats, setStats] = useState(null);
  useEffect(() => {
    let live = true;
    company.stats(range).then((data) => { if (live) setStats(data); }).catch(() => {});
    return () => { live = false; };
  }, [range]);
  return { range, setRange, stats };
}

export default function RangeFilter({ range, onChange }) {
  return (
    <div className="pill-toggle range-filter" role="tablist" aria-label="Time range">
      {RANGES.map((entry) => (
        <button
          key={entry.key}
          type="button"
          className={range === entry.key ? 'is-active' : ''}
          onClick={() => onChange(entry.key)}
        >
          {entry.label}
        </button>
      ))}
    </div>
  );
}

const SECTION_LABELS = {
  blogs: [['published', 'Published'], ['held', 'Held'], ['draft', 'Drafts'], ['total', 'Total blogs']],
  images: [['generated', 'Generated'], ['failed', 'Failed'], ['pending', 'Pending'], ['total', 'Total images']],
  tasks: [['done', 'Done'], ['blocked', 'Blocked'], ['failed', 'Failed'], ['total', 'Total tasks']],
  research: [['approved', 'Approved'], ['rejected', 'Rejected'], ['pending_manager', 'Pending'], ['total', 'Total research']],
  courses: [['published', 'Published'], ['review', 'In review'], ['total', 'Total courses']],
  activity: [['info', 'Info'], ['warn', 'Warnings'], ['error', 'Errors'], ['total', 'Total activity']],
  escalations: [['open', 'Open'], ['total', 'Total escalations']],
  alerts: [['open', 'Open'], ['total', 'Total alerts']],
  approvals: [['pending', 'Pending'], ['approved', 'Approved'], ['total', 'Total approvals']],
};

export function RangeStatsBar({ sections = ['blogs', 'images', 'tasks'] }) {
  const { range, setRange, stats } = useRangeStats('today');
  const chips = [];
  for (const section of sections) {
    if (section === 'spend') {
      chips.push({ label: 'Spend', value: `$${Number(stats?.spend?.spentUsd || 0).toFixed(3)}` });
      chips.push({ label: 'Model calls', value: stats?.spend?.calls || 0 });
      continue;
    }
    for (const [key, label] of SECTION_LABELS[section] || []) {
      chips.push({ label, value: stats?.[section]?.[key] || 0 });
    }
  }
  return (
    <div className="range-stats-bar">
      <RangeFilter range={range} onChange={setRange} />
      <div className="range-stats-chips">
        {chips.map((chip) => (
          <div className="range-stat-chip" key={chip.label}>
            <span>{chip.label} · {RANGES.find((r) => r.key === range)?.label}</span>
            <strong>{chip.value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
