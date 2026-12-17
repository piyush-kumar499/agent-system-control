'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

/** Poll an office endpoint. Keeps the last good payload during refreshes. */
export function useOfficePoll(path, intervalMs = 6000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const next = await api(path);
      setData(next);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    reload();
    const timer = setInterval(reload, intervalMs);
    return () => clearInterval(timer);
  }, [reload, intervalMs]);

  return { data, error, loading, reload };
}

export const STATE_COLORS = {
  working: '#34d399',
  idle: '#94a3b8',
  error: '#f87171',
  waiting: '#fbbf24',
  disabled: '#64748b',
};

export const STATE_LABELS = {
  working: 'Working',
  idle: 'Idle',
  error: 'Error',
  waiting: 'Waiting on you',
  disabled: 'Blocked',
};

export function findAgent(layout, agentId) {
  if (!layout?.floors) return null;
  for (const floor of layout.floors) {
    for (const room of floor.rooms) {
      const desk = room.desks.find((d) => d.agentId === agentId);
      if (desk) return { ...desk, room, floor };
    }
  }
  return null;
}

export function money(value) {
  return `$${Number(value || 0).toFixed(4)}`;
}
