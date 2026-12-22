'use client';

import { useEffect } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Notice, Page, Stat, State, money, relativeTime, useApi } from '@/components/Ui';
import { TrendChart } from '@/components/Charts';
import { company } from '@/lib/api';

/*
 * Health & heartbeats.
 *
 * A request can succeed while the worker or the company clock is dead. This
 * page reads the heartbeat rows each background loop writes, compares the age
 * of the last one against that loop's cadence, and shows queue depths plus the
 * latest error activity. It refreshes itself every 15 seconds while visible.
 */

const STATE_TONE = { ok: 'good', error: 'bad', stale: 'warn', never: 'neutral' };
const STATE_LABEL = { ok: 'Alive', error: 'Error', stale: 'Stale', never: 'Never seen' };

function formatDuration(ms) {
  if (ms === null || ms === undefined) return '—';
  if (ms < 60_000) return Math.round(ms / 1000) + 's';
  if (ms < 3_600_000) return Math.round(ms / 60_000) + 'm';
  if (ms < 86_400_000) return Math.round(ms / 3_600_000) + 'h';
  return Math.round(ms / 86_400_000) + 'd';
}

function formatUptime(seconds) {
  const total = Math.max(0, Number(seconds || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = Math.floor(total % 60);
  if (days) return days + 'd ' + hours + 'h';
  if (hours) return hours + 'h ' + minutes + 'm';
  if (minutes) return minutes + 'm ' + secs + 's';
  return secs + 's';
}

function chartTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const HEALTH_THRESHOLDS = [
  { min: 80, color: '#10b981' },
  { min: 50, color: '#f59e0b' },
  { min: -1, color: '#e11d48' },
];

export default function HealthPage() {
  const health = useApi(() => company.health(), []);
  const reload = health.reload;

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) reload();
    }, 15_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const data = health.data;
  const services = data?.services || [];
  const queues = data?.queues || {};
  const budget = data?.spend?.budget || null;
  const projection = budget?.projection || null;
  const loopIssues = services.filter((service) => service.state === 'error' || service.state === 'stale');
  const openQueues =
    Number(queues.workQueued || 0) +
    Number(queues.workInProgress || 0) +
    Number(queues.tasksAssigned || 0) +
    Number(queues.tasksInReview || 0) +
    Number(queues.tasksNeedsRevision || 0) +
    Number(queues.approvalsPending || 0) +
    Number(queues.imagesPending || 0) +
    Number(queues.imagesProcessing || 0) +
    Number(queues.escalationsOpen || 0);

  return (
    <Shell pathname="/health">
      <Page
        eyebrow="Setup"
        title="Health & heartbeats"
        subtitle="Are the worker and the company clock still ticking? Loop heartbeats, queue depths, database reachability and recent failures."
        actions={
          <>
            {data ? <span className="soft health-checked">Checked {relativeTime(data.checkedAt)}</span> : null}
            <button type="button" className="btn btn-quiet" onClick={() => reload()} disabled={health.loading}>
              Refresh
            </button>
          </>
        }
      >
        <RangeStatsBar sections={['tasks','activity']} />
        <State loading={health.loading} error={health.error} onRetry={reload}>
          {data ? (
            <>
              {data.database?.ok === false ? (
                <Notice tone="bad">Database is unreachable: {data.database.error || 'no response'}</Notice>
              ) : null}
              {loopIssues.length ? (
                <Notice tone={loopIssues.some((service) => service.state === 'error') ? 'bad' : 'warn'}>
                  {loopIssues.map((service) => service.label).join(', ')}{' '}
                  {loopIssues.length === 1 ? 'has' : 'have'} missed an expected heartbeat. Check the Render
                  service logs.
                </Notice>
              ) : null}
              {data.edulari?.ok === false ? (
                <Notice tone="warn">
                  Edulari did not answer its health check ({data.edulari.mode}): {data.edulari.error || 'no response'}
                </Notice>
              ) : null}

              <div className="grid grid-4 ops-stats">
                <Stat
                  label="API uptime"
                  value={formatUptime(data.process?.uptimeSeconds)}
                  note={'Booted ' + relativeTime(data.process?.bootedAt)}
                  tone={loopIssues.length ? 'warn' : 'good'}
                />
                <Stat
                  label="Database"
                  value={data.database?.ok ? data.database.latencyMs + ' ms' : 'Down'}
                  note={data.database?.ok ? 'Reachable' : String(data.database?.error || 'Unreachable')}
                  tone={data.database?.ok ? 'good' : 'bad'}
                />
                <Stat
                  label="Spend today"
                  value={money(data.spend?.todayUsd, 4)}
                  note={
                    projection
                      ? money(projection.projectedUsd) + ' projected this month'
                      : 'No budget state yet'
                  }
                />
                <Stat
                  label="Open queues"
                  value={String(openQueues)}
                  note={
                    Number(data.errors24h?.error || 0) +
                    ' error(s) · ' +
                    Number(data.errors24h?.warn || 0) +
                    ' warning(s) in 24h'
                  }
                  tone={Number(data.errors24h?.error || 0) > 0 ? 'warn' : undefined}
                />
              </div>

              <div className="chart-grid">
                <div className="chart-panel">
                  <div className="chart-panel-head">
                    <div>
                      <h3>Health heartbeat · last 24h</h3>
                      <p>Live score from database, loop heartbeats, Edulari and recent errors. Refreshes every 15s.</p>
                    </div>
                    <div className="chart-panel-value" style={{ color: data.healthScore >= 80 ? '#047857' : data.healthScore >= 50 ? '#b45309' : '#be123c' }}>
                      {Number(data.healthScore ?? 0)}<small>/ 100</small>
                    </div>
                  </div>
                  <TrendChart
                    points={data.history || []}
                    valueKey="score"
                    live
                    minValue={0}
                    maxValue={100}
                    thresholds={HEALTH_THRESHOLDS}
                    label="Health score over the last 24 hours"
                    formatValue={(value) => `${Math.round(value)} / 100`}
                    formatX={(point) => chartTime(point.at)}
                  />
                  <div className="chart-legend">
                    <span><i style={{ background: '#10b981' }} />Healthy</span>
                    <span><i style={{ background: '#f59e0b' }} />Degraded</span>
                    <span><i style={{ background: '#e11d48' }} />Critical</span>
                  </div>
                </div>

                <div className="chart-panel">
                  <div className="chart-panel-head">
                    <div>
                      <h3>Database latency · last 24h</h3>
                      <p>Milliseconds per reachability check.</p>
                    </div>
                    <div className="chart-panel-value">
                      {Number(data.database?.latencyMs || 0)}<small>ms</small>
                    </div>
                  </div>
                  <TrendChart
                    points={data.history || []}
                    valueKey="dbLatencyMs"
                    color="#5b5bf5"
                    label="Database latency over the last 24 hours"
                    formatValue={(value) => `${Math.round(value)} ms`}
                    formatX={(point) => chartTime(point.at)}
                  />
                </div>

                <div className="chart-panel">
                  <div className="chart-panel-head">
                    <div>
                      <h3>Open queues · last 24h</h3>
                      <p>Work, tasks, approvals and images waiting.</p>
                    </div>
                    <div className="chart-panel-value">
                      {openQueues}<small>open</small>
                    </div>
                  </div>
                  <TrendChart
                    points={data.history || []}
                    valueKey="openQueues"
                    color="#f59e0b"
                    label="Open queues over the last 24 hours"
                    formatValue={(value) => `${Math.round(value)} open`}
                    formatX={(point) => chartTime(point.at)}
                  />
                </div>
              </div>

              <Card
                title="Background loops"
                subtitle="Each loop stamps a heartbeat on every pass. If the last stamp is older than its expected window, it has stopped ticking."
              >
                <div className="grid grid-3">
                  {services.map((service) => (
                    <div className="health-service" key={service.service}>
                      <div className="health-service-head">
                        <strong>{service.label}</strong>
                        <Badge tone={STATE_TONE[service.state] || 'neutral'}>
                          {STATE_LABEL[service.state] || service.state}
                        </Badge>
                      </div>
                      {service.detail ? <p className="health-detail">{service.detail}</p> : null}
                      <p className="health-sub">{service.description}</p>
                      <div className="health-meta">
                        <span>
                          Last seen:{' '}
                          {service.lastSeenAt ? relativeTime(service.lastSeenAt) : 'never'}
                        </span>
                        <span>Expected within {formatDuration(service.expectedWithinMs)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              <div className="split">
                <Card
                  title="Queues & work in flight"
                  subtitle="What is waiting, what is with agents, and what still needs a decision."
                >
                  <div className="kv">
                    <div>
                      <span>Agent work</span>
                      <strong>
                        {Number(queues.workQueued || 0)} queued · {Number(queues.workInProgress || 0)} running
                      </strong>
                    </div>
                    <div>
                      <span>Failed work (24h)</span>
                      <strong>{Number(queues.workFailed24h || 0)}</strong>
                    </div>
                    <div>
                      <span>Tasks in flight</span>
                      <strong>
                        {Number(queues.tasksAssigned || 0)} assigned · {Number(queues.tasksInReview || 0)} review ·{' '}
                        {Number(queues.tasksNeedsRevision || 0)} revise
                      </strong>
                    </div>
                    <div>
                      <span>Approvals</span>
                      <strong>{Number(queues.approvalsPending || 0)} pending</strong>
                    </div>
                    <div>
                      <span>Images</span>
                      <strong>
                        {Number(queues.imagesPending || 0)} pending · {Number(queues.imagesProcessing || 0)} rendering ·{' '}
                        {Number(queues.imagesFailed || 0)} failed
                      </strong>
                    </div>
                    <div>
                      <span>Escalations</span>
                      <strong>{Number(queues.escalationsOpen || 0)} open</strong>
                    </div>
                  </div>
                </Card>

                <Card
                  title="Dependencies & controls"
                  subtitle="What the API depends on, and whether the company is allowed to run."
                >
                  <div className="kv">
                    <div>
                      <span>Database</span>
                      <strong>
                        {data.database?.ok ? 'Reachable' : 'Unreachable'} · {Number(data.database?.latencyMs || 0)} ms
                      </strong>
                    </div>
                    <div>
                      <span>Edulari</span>
                      <strong>
                        {data.edulari?.ok ? 'Connected' : 'Unavailable'} · {data.edulari?.mode || 'unknown'}
                      </strong>
                    </div>
                    <div>
                      <span>Office power</span>
                      <strong>
                        {data.officeEnabled === false ? 'Paused' : 'On'}
                        {data.cycleRunning ? ' · cycle running' : ''}
                      </strong>
                    </div>
                    <div>
                      <span>API process</span>
                      <strong>
                        Node {data.process?.node} · {Number(data.process?.memoryMb || 0)} MB
                      </strong>
                    </div>
                    <div>
                      <span>Budget projection</span>
                      <strong>
                        {projection
                          ? money(projection.projectedUsd) + ' · ' + projection.level
                          : 'No budget state'}
                      </strong>
                    </div>
                    <div>
                      <span>Errors (24h)</span>
                      <strong>
                        {Number(data.errors24h?.error || 0)} errors · {Number(data.errors24h?.warn || 0)} warnings
                      </strong>
                    </div>
                  </div>
                  {projection?.level === 'over' ? (
                    <Notice tone="bad">
                      Projected spend is {money(projection.overBudgetUsd)} over the {money(budget?.budgetUsd)}{' '}
                      monthly budget. <a href="/budget">Review budget</a>
                    </Notice>
                  ) : null}
                </Card>
              </div>

              <Card
                title="Recent errors"
                subtitle="The latest failures written to the activity log by agents or loops."
              >
                {data.errors24h?.recent?.length ? (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>When</th>
                          <th>Agent</th>
                          <th>Level</th>
                          <th>Message</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.errors24h.recent.map((row) => (
                          <tr key={row.id}>
                            <td className="soft">{relativeTime(row.created_at)}</td>
                            <td>{row.agent_name || row.agent_id || 'System'}</td>
                            <td>
                              <Badge tone="bad">{row.level}</Badge>
                            </td>
                            <td>{row.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty">No error activity has been recorded.</div>
                )}
              </Card>
            </>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
