'use client';

import Shell from '@/components/Shell';
import { Badge, Card, Page, State } from '@/components/Ui';
import { useLoad } from '@/lib/useLoad';

export default function ActivityPage() {
  const { data, error, loading } = useLoad('/api/activity?limit=200');

  return (
    <Shell>
      <Page title="Activity" subtitle="What every agent is doing, recent outputs and errors.">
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
