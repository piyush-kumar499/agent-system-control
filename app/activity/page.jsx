'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Page, State } from '@/components/Ui';
import { useLoad } from '@/lib/useLoad';

export default function ActivityPage() {
  const [level, setLevel] = useState('');
  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get('level') || '';
    setLevel(value);
  }, []);
  const query = level ? `?level=${encodeURIComponent(level)}` : '';
  const { data, error, loading, reload } = useLoad(`/api/activity${query ? `${query}&` : '?'}limit=200`);

  return (
    <Shell>
      <Page title="Activity" subtitle="What every agent is doing, recent outputs and errors.">
        <div className="row-actions" style={{ marginBottom: 10 }}>
          <Link className={!level ? 'btn' : 'btn-ghost'} href="/activity">All</Link>
          <Link className={level === 'error' ? 'btn' : 'btn-ghost'} href="/activity?level=error">Errors only</Link>
          <button type="button" className="btn-ghost" onClick={reload}>Refresh</button>
        </div>
        <State loading={loading} error={error} empty={!data?.length ? 'No activity recorded yet.' : null}>
          <Card>
            <table>
              <thead><tr><th>When</th><th>Agent</th><th>Level</th><th>Message</th></tr></thead>
              <tbody>
                {(data || []).map((row) => (
                  <tr key={row.id}>
                    <td className="muted">{row.created_at}</td>
                    <td className="mono">{row.agent_id || '—'}</td>
                    <td><Badge tone={row.level === 'error' ? 'bad' : row.level === 'warn' ? 'warn' : 'neutral'}>{row.level}</Badge></td>
                    <td>{row.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </State>
      </Page>
    </Shell>
  );
}
