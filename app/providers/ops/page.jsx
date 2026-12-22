'use client';

import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Notice, Page, State, Stat, money, relativeTime, useApi } from '@/components/Ui';
import { TrendChart } from '@/components/Charts';
import { company } from '@/lib/api';

/*
 * Provider & model operations.
 *
 * Key health (active, cooling down, disabled), rolling success rate, latency
 * and cost per provider and model, recent failed calls and model failures,
 * and a live failover probe that runs through the real key-rotation path.
 * Key material is never returned by the API, so nothing here can leak one.
 */

const WINDOWS = [
  { value: 24, label: '24 hours' },
  { value: 168, label: '7 days' },
  { value: 720, label: '30 days' },
];

const EVAL_TONE = {
  ok: 'good',
  pending: 'neutral',
  degraded: 'warn',
  cooldown: 'warn',
  error: 'bad',
  unchecked: 'neutral',
};

function formatMs(ms) {
  if (ms === null || ms === undefined) return '—';
  const n = Number(ms);
  if (!Number.isFinite(n)) return '—';
  if (n < 1000) return Math.round(n) + ' ms';
  return (n / 1000).toFixed(n < 10_000 ? 2 : 1) + ' s';
}

function rateTone(rate) {
  if (rate === null || rate === undefined) return 'neutral';
  if (rate >= 95) return 'good';
  if (rate >= 80) return 'warn';
  return 'bad';
}

function timelineTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const RATE_THRESHOLDS = [
  { min: 95, color: '#10b981' },
  { min: 80, color: '#f59e0b' },
  { min: -1, color: '#e11d48' },
];

function KeyRow({ keyRow }) {
  const statusTone = keyRow.coolingDown ? 'warn' : keyRow.status === 'active' ? 'good' : 'bad';
  return (
    <div className="ops-key">
      <Badge tone={statusTone}>
        {keyRow.coolingDown ? 'cooling' : keyRow.status}
      </Badge>
      <strong>{keyRow.label || 'Key ' + String(keyRow.id).slice(0, 6)}</strong>
      {keyRow.coolingDown && keyRow.cooldownUntil ? (
        <span className="soft">until {new Date(keyRow.cooldownUntil).toLocaleTimeString()}</span>
      ) : null}
      {Number(keyRow.errorCount || 0) > 0 ? (
        <span className="soft">{keyRow.errorCount} errors</span>
      ) : null}
      {keyRow.lastError ? <span className="ops-err-detail">{keyRow.lastError}</span> : null}
      {keyRow.lastUsedAt ? <span className="soft ops-key-time">{relativeTime(keyRow.lastUsedAt)}</span> : null}
    </div>
  );
}

function FailoverResult({ result }) {
  if (!result) return null;
  if (result.ok) {
    return (
      <Notice tone="ok">
        Failover probe succeeded on {result.modelId} in {formatMs(result.latencyMs)} using{' '}
        {result.attempts} attempt{result.attempts === 1 ? '' : 's'}.{' '}
        {result.failoverReady
          ? 'Another usable key is available for failover.'
          : 'No second usable key is available for failover.'}
        {result.responsePreview ? ' Reply: “' + result.responsePreview + '”' : ''}
      </Notice>
    );
  }
  return (
    <Notice tone="bad">
      Failover probe failed{result.latencyMs ? ' after ' + formatMs(result.latencyMs) : ''}:{' '}
      {result.error || 'unknown error'}
      {result.failoverReady
        ? ' Another usable key is available.'
        : ' No second usable key is available for failover.'}
    </Notice>
  );
}

export default function ProviderOpsPage() {
  const [hours, setHours] = useState(24);
  const [probingId, setProbingId] = useState('');
  const [probeResult, setProbeResult] = useState({});
  const [probeError, setProbeError] = useState('');
  const ops = useApi(() => company.providerOps(hours), [hours]);

  const reload = ops.reload;
  useEffect(() => {
    if (hours !== 24) return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden) reload();
    }, 30_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hours]);

  const runProbe = async (providerId) => {
    setProbingId(providerId);
    setProbeError('');
    try {
      const result = await company.testProviderFailover({ providerId });
      setProbeResult((current) => ({ ...current, [providerId]: result }));
    } catch (err) {
      setProbeError(err?.message || 'Could not run the failover probe.');
    } finally {
      setProbingId('');
    }
  };

  const data = ops.data;
  const summary = data?.summary;

  return (
    <Shell pathname="/providers/ops">
      <Page
        eyebrow="Setup"
        title="Provider & model ops"
        subtitle="Key health and cooldowns, rolling success rate, latency and cost per provider and model, failure history, and a live failover test through the real key rotation."
        actions={
          <>
            <select
              className="ops-window"
              value={hours}
              onChange={(event) => setHours(Number(event.target.value))}
              aria-label="Rolling window"
            >
              {WINDOWS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  Last {entry.label}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-quiet" onClick={() => ops.reload()} disabled={ops.loading}>
              Refresh
            </button>
          </>
        }
      >
        {probeError ? <Notice tone="bad">{probeError}</Notice> : null}

        <State loading={ops.loading} error={ops.error} onRetry={() => ops.reload()}>
          {data ? (
            <>
              <div className="grid grid-4 ops-stats">
                <Stat
                  label="Calls"
                  value={String(summary?.calls ?? 0)}
                  note={`${summary?.providers ?? 0} providers · last ${data.windowHours}h`}
                />
                <Stat
                  label="Success rate"
                  value={summary?.successRate === null || summary?.successRate === undefined ? '—' : summary.successRate + '%'}
                  note={`${summary?.errors ?? 0} failed calls`}
                  tone={summary?.errors > 0 ? 'bad' : 'good'}
                />
                <Stat
                  label="Key health"
                  value={`${summary?.activeKeys ?? 0} active`}
                  note={`${summary?.coolingKeys ?? 0} cooling · ${summary?.disabledKeys ?? 0} disabled`}
                  tone={Number(summary?.coolingKeys || 0) > 0 ? 'warn' : undefined}
                />
                <Stat
                  label="Models"
                  value={`${(summary?.healthyModels ?? 0) + (summary?.degradedModels ?? 0) + (summary?.coolingModels ?? 0) + (summary?.failedModels ?? 0) + (summary?.uncheckedModels ?? 0)} tracked`}
                  note={`${summary?.healthyModels ?? 0} ok · ${summary?.degradedModels ?? 0} degraded · ${summary?.failedModels ?? 0} failed`}
                  tone={Number(summary?.failedModels || 0) > 0 ? 'bad' : Number(summary?.degradedModels || 0) > 0 ? 'warn' : 'good'}
                />
              </div>

              <div className="chart-grid">
                <div className="chart-panel">
                  <div className="chart-panel-head">
                    <div>
                      <h3>Success rate · last 24h</h3>
                      <p>Successful provider calls per hour. Live every 30s.</p>
                    </div>
                    <div className="chart-panel-value" style={{ color: summary?.successRate >= 95 ? '#047857' : summary?.successRate >= 80 ? '#b45309' : '#be123c' }}>
                      {summary?.successRate === null || summary?.successRate === undefined ? '—' : summary.successRate + '%'}
                    </div>
                  </div>
                  <TrendChart
                    points={data.timeline || []}
                    valueKey="successRate"
                    thresholds={RATE_THRESHOLDS}
                    live
                    minValue={0}
                    maxValue={100}
                    label="Provider success rate over the last 24 hours"
                    formatValue={(value) => `${Math.round(value)}%`}
                    formatX={(point) => timelineTime(point.at)}
                    emptyText="No provider calls in the last 24 hours"
                  />
                  <div className="chart-legend">
                    <span><i style={{ background: '#10b981' }} />95%+</span>
                    <span><i style={{ background: '#f59e0b' }} />80–95%</span>
                    <span><i style={{ background: '#e11d48' }} />Below 80%</span>
                  </div>
                </div>

                <div className="chart-panel">
                  <div className="chart-panel-head">
                    <div>
                      <h3>Average latency · last 24h</h3>
                      <p>Average call latency per hour.</p>
                    </div>
                    <div className="chart-panel-value">{formatMs(summary?.avgLatencyMs)}</div>
                  </div>
                  <TrendChart
                    points={data.timeline || []}
                    valueKey="avgLatencyMs"
                    color="#5b5bf5"
                    label="Average provider latency over the last 24 hours"
                    formatTick={(value) => {
                      const n = Number(value);
                      if (!Number.isFinite(n) || n <= 0) return '0';
                      if (n < 1000) return `${Math.round(n)}ms`;
                      return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}s`;
                    }}
                    formatValue={(value) => formatMs(value)}
                    formatX={(point) => timelineTime(point.at)}
                    emptyText="No latency data yet"
                  />
                </div>

                <div className="chart-panel">
                  <div className="chart-panel-head">
                    <div>
                      <h3>Calls · last 24h</h3>
                      <p>Hourly provider call volume.</p>
                    </div>
                    <div className="chart-panel-value">{Number(summary?.calls ?? 0)}</div>
                  </div>
                  <TrendChart
                    points={data.timeline || []}
                    valueKey="calls"
                    color="#0ea5e9"
                    label="Provider calls over the last 24 hours"
                    formatValue={(value, point) => `${Math.round(value)} calls · ${Math.round(point?.errors || 0)} errors`}
                    formatX={(point) => timelineTime(point.at)}
                    emptyText="No provider calls in the last 24 hours"
                  />
                </div>
              </div>

              {data.providers.length ? (
                <div className="ops-provider-list">
                  {data.providers.map((provider) => {
                    const result = probeResult[provider.id];
                    return (
                      <Card
                        key={provider.id}
                        title={provider.name}
                        subtitle={`${provider.kind} · ${money(provider.stats.costUsd, 4)} spent in the last ${data.windowHours}h`}
                        actions={
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => runProbe(provider.id)}
                            disabled={probingId === provider.id}
                          >
                            {probingId === provider.id ? 'Testing…' : 'Test failover'}
                          </button>
                        }
                      >
                        <div className="ops-provider-top">
                          <Badge tone={provider.status === 'active' ? 'good' : 'bad'}>{provider.status}</Badge>
                          <Badge tone={provider.keys.active > 0 ? 'good' : 'bad'}>
                            {provider.keys.active} active key{provider.keys.active === 1 ? '' : 's'}
                          </Badge>
                          {provider.keys.cooling > 0 ? (
                            <Badge tone="warn">{provider.keys.cooling} cooling</Badge>
                          ) : null}
                          {provider.keys.disabled > 0 ? (
                            <Badge tone="bad">{provider.keys.disabled} disabled</Badge>
                          ) : null}
                          <Badge tone={provider.failover.ready ? 'good' : 'warn'}>
                            {provider.failover.ready
                              ? 'Failover ready (' + provider.failover.backupKeysAvailable + ' backup)'
                              : 'No failover backup key'}
                          </Badge>
                          {provider.baseUrl ? <span className="soft ops-base">{provider.baseUrl}</span> : null}
                        </div>

                        <div className="ops-provider-stats">
                          <span>
                            <strong>{provider.stats.calls}</strong> calls
                          </span>
                          <span>
                            <strong className={provider.stats.successRate !== null && provider.stats.successRate < 80 ? 'error' : ''}>
                              {provider.stats.successRate === null ? '—' : provider.stats.successRate + '%'}
                            </strong>{' '}
                            success
                          </span>
                          <span>
                            <strong>{formatMs(provider.stats.avgLatencyMs)}</strong> avg latency
                          </span>
                          <span>
                            <strong>{provider.stats.errors}</strong> errors
                          </span>
                          {provider.stats.lastErrorAt ? (
                            <span className="soft">last error {relativeTime(provider.stats.lastErrorAt)}</span>
                          ) : null}
                        </div>

                        <FailoverResult result={result} />

                        {provider.keyRows?.length ? (
                          <div className="ops-keys">
                            {provider.keyRows.map((keyRow) => (
                              <KeyRow key={keyRow.id} keyRow={keyRow} />
                            ))}
                          </div>
                        ) : (
                          <div className="empty">No saved keys for this provider yet.</div>
                        )}

                        {provider.models.length ? (
                          <div className="table-wrap ops-models">
                            <table>
                              <thead>
                                <tr>
                                  <th>Model</th>
                                  <th>Status</th>
                                  <th>Evaluation</th>
                                  <th>Success</th>
                                  <th>Avg latency</th>
                                  <th>Calls</th>
                                </tr>
                              </thead>
                              <tbody>
                                {provider.models.map((model) => {
                                  const evaluation = model.evaluation;
                                  const evalStatus = evaluation?.status || 'unchecked';
                                  return (
                                    <tr key={model.id || model.modelId}>
                                      <td>
                                        <strong>{model.label || model.modelId}</strong>
                                        <small className="soft"> {model.modelId}</small>
                                        {model.isPaid ? <Badge tone="warn">Paid</Badge> : null}
                                      </td>
                                      <td>
                                        <Badge tone={model.status === 'active' ? 'good' : 'neutral'}>{model.status}</Badge>
                                      </td>
                                      <td>
                                        <Badge tone={EVAL_TONE[evalStatus] || 'neutral'}>{evalStatus}</Badge>
                                        {evaluation?.coolingDown ? <Badge tone="warn">cooling</Badge> : null}
                                        {evaluation?.lastError ? (
                                          <div className="ops-err-detail">{evaluation.lastError}</div>
                                        ) : null}
                                        {evaluation?.lastCheckedAt ? (
                                          <small className="soft"> checked {relativeTime(evaluation.lastCheckedAt)}</small>
                                        ) : null}
                                      </td>
                                      <td>
                                        <Badge tone={rateTone(model.stats.successRate)}>
                                          {model.stats.successRate === null ? '—' : model.stats.successRate + '%'}
                                        </Badge>
                                      </td>
                                      <td>{formatMs(model.stats.avgLatencyMs)}</td>
                                      <td>{model.stats.calls}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        ) : null}
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <div className="empty">No providers configured yet.</div>
              )}

              <div className="grid grid-2 ops-feeds">
                <Card
                  title="Recent failed calls"
                  subtitle={`Failed spend rows in the last ${data.windowHours}h, with latency, retries and the cycle that issued them.`}
                >
                  {data.recentErrorCalls.length ? (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>When</th>
                            <th>Agent</th>
                            <th>Provider / model</th>
                            <th>Latency</th>
                            <th>Error</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.recentErrorCalls.map((call) => (
                            <tr key={call.id}>
                              <td title={call.createdAt}>{relativeTime(call.createdAt)}</td>
                              <td>{call.agentName || '—'}</td>
                              <td>
                                <strong>{call.provider}</strong>
                                <small className="soft"> {call.model || ''}</small>
                              </td>
                              <td>
                                {formatMs(call.latencyMs)}
                                {call.retryCount ? <small className="soft"> · {call.retryCount} retries</small> : null}
                              </td>
                              <td className="ops-err-detail">{call.error || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="empty">No failed calls in this window.</div>
                  )}
                </Card>

                <Card
                  title="Model failure history"
                  subtitle="Runtime model failures recorded against an agent, provider and model."
                >
                  {data.recentFailures.length ? (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>When</th>
                            <th>Provider / model</th>
                            <th>Agent</th>
                            <th>Error</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.recentFailures.map((failure) => (
                            <tr key={failure.id}>
                              <td title={failure.createdAt}>{relativeTime(failure.createdAt)}</td>
                              <td>
                                <strong>{failure.providerId || '—'}</strong>
                                <small className="soft"> {failure.modelId || ''}</small>
                              </td>
                              <td>{failure.agentId || '—'}</td>
                              <td className="ops-err-detail">{failure.error || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="empty">No model failures recorded.</div>
                  )}
                </Card>
              </div>
            </>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
