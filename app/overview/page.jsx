'use client';

import Shell from '@/components/Shell';
import { Badge, Card, Page, State } from '@/components/Ui';
import { useLoad } from '@/lib/useLoad';

export default function OverviewPage() {
  const { data, error, loading } = useLoad('/api/status');

  return (
    <Shell>
      <Page title="Overview" subtitle="Live status of every agent and today's spend.">
        <State loading={loading} error={error}>
          <div className="grid grid-3">
            <Card>
              <div className="stat">{data?.agents?.length ?? 0}</div>
              <div className="stat-label">Agents</div>
            </Card>
            <Card>
              <div className="stat">
                {data?.agents?.filter((a) => a.status === 'active').length ?? 0}
              </div>
              <div className="stat-label">Active now</div>
            </Card>
            <Card>
              <div className="stat">${data?.globalCap ?? 0}</div>
              <div className="stat-label">Global daily cap</div>
            </Card>
          </div>

          <Card title="Agents">
            <div className="grid grid-3">
              {(data?.agents || []).map((agent) => (
                <div key={agent.id} className="card" style={{ margin: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{agent.name}</strong>
                    <Badge tone={agent.status === 'active' ? 'good' : 'warn'}>{agent.status}</Badge>
                  </div>
                  <p className="muted" style={{ margin: '4px 0 10px' }}>{agent.subject}</p>
                  <div className="stat-label">
                    Today: {Object.entries(agent.completedToday || {})
                      .map(([type, n]) => `${type} ${n}`)
                      .join(' · ') || 'nothing yet'}
                  </div>
                  <div className="stat-label">Spend: ${Number(agent.spendToday || 0).toFixed(4)} / ${agent.dailyCapUsd}</div>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Recent activity">
            <table>
              <thead>
                <tr><th>When</th><th>Agent</th><th>Level</th><th>Message</th></tr>
              </thead>
              <tbody>
                {(data?.recentActivity || []).slice(0, 12).map((row) => (
                  <tr key={row.id}>
                    <td className="muted">{row.created_at}</td>
                    <td>{row.agent_id || '—'}</td>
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
