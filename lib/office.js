'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

/**
 * Poll an office endpoint. Keeps the last good payload during refreshes, waits
 * for each request to finish before scheduling the next, and backs off when
 * the server is unavailable (or the hosted database's read quota is paused)
 * so a broken endpoint is not hammered every few seconds.
 */
export function useOfficePoll(path, intervalMs = 15000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const timerRef = useRef(null);
  const failuresRef = useRef(0);
  const mountedRef = useRef(true);

  const run = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    try {
      const next = await api(path);
      if (!mountedRef.current) return;
      setData(next);
      setError(null);
      failuresRef.current = 0;
    } catch (err) {
      if (!mountedRef.current) return;
      failuresRef.current += 1;
      setError(err);
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        const failures = failuresRef.current;
        const delay =
          failures > 0
            ? Math.min(intervalMs * 2 ** Math.min(failures, 5), 300000)
            : intervalMs;
        timerRef.current = setTimeout(run, delay);
      }
    }
  }, [path, intervalMs]);

  useEffect(() => {
    mountedRef.current = true;
    failuresRef.current = 0;
    run();
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [run]);

  const reload = useCallback(() => run(), [run]);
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
