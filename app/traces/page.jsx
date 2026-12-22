'use client';

import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Field, Notice, Page, State, money, relativeTime, shortDate, useApi } from '@/components/Ui';
import { TrendChart } from '@/components/Charts';
import { company } from '@/lib/api';

/*
 * Run traces & replay.
 *
 * Each company cycle is one trace: every model call made during the cycle
 * (latency, status, retries, tokens, cost, error), the agent activity logged
 * in between, and the cycle run row that closed it. Selecting a trace replays
 * the steps in order, so a failure can be walked through without digging
 * through spend rows and activity logs separately.
 */

const STATUS_OPTIONS = [
  { value: '', label: 'All outcomes' },
  { value: 'done', label: 'Done' },
  { value: 'warn', label: 'Warnings' },
  { value: 'failed', label: 'Failed' },
  { value: 'error', label: 'Error' },
];

const TONE = {
  done: 'good',
  ok: 'good',
  warn: 'warn',
  failed: 'bad',
  error: 'bad',
  running: 'neutral',
  queued: 'neutral',
};

function statusLabel(value) {
  const key = String(value || '').toLowerCase();
  if (key === 'done' || key === 'ok') return 'Done';
  if (key === 'warn') return 'Warning';
  if (key === 'failed') return 'Failed';
  if (key === 'error') return 'Error';
  if (!key) return 'Unknown';
  return key.charAt(0).toUpperCase() + key.slice(1);
}

function formatDuration(ms) {
  if (ms === null || ms === undefined) return '-';
  const n = Number(ms);
  if (!Number.isFinite(n)) return '-';
  if (n <= 0) return '0ms';
  if (n < 1000) return Math.round(n) + 'ms';
  if (n < 60_000) return (n / 1000).toFixed(n < 10_000 ? 2 : 1) + 's';
  if (n < 3_600_000) return Math.floor(n / 60_000) + 'm ' + Math.round((n % 60_000) / 1000) + 's';
  return Math.floor(n / 3_600_000) + 'h ' + Math.round((n % 3_600_000) / 60_000) + 'm';
}

function formatTokens(value) {
  const n = Number(value || 0);
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return String(n);
}

function formatOffset(ms) {
  const n = Math.max(0, Number(ms || 0));
  if (n < 1000) return n + 'ms';
  if (n < 60_000) return (n / 1000).toFixed(2) + 's';
  return Math.floor(n / 60_000) + 'm ' + Math.round((n % 60_000) / 1000) + 's';
}

function stepTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function TraceRow({ trace, active, onSelect }) {
  return (
    <button
      type="button"
      className={'trace-row' + (active ? ' is-active' : '')}
      onClick={() => onSelect(trace.id)}
    >
      <div className="trace-row-top">
        <Badge tone={TONE[String(trace.status || '').toLowerCase()] || 'neutral'}>
          {statusLabel(trace.status)}
        </Badge>
        <span className="trace-row-time">{relativeTime(trace.startedAt)}</span>
      </div>
      <strong className="trace-row-summary">{trace.summary}</strong>
      <div className="trace-row-stats">
        <span>{trace.calls} call{trace.calls === 1 ? '' : 's'}</span>
        {trace.errors > 0 ? <span className="trace-row-errors">{trace.errors} failed</span> : null}
        <span>{formatDuration(trace.durationMs)}</span>
        {Number(trace.costUsd) > 0 ? <span>{money(trace.costUsd, 4)}</span> : null}
      </div>
      <span className="trace-row-id">{trace.id}</span>
    </button>
  );
}

export default function TracesPage() {
  const [status, setStatus] = useState('');
  const [agentId, setAgentId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);
  const [stepIndex, setStepIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);

  const traces = useApi(() => company.traces({ limit: 50, status, agentId }), [status, agentId]);
  const people = useApi(() => company.people(), []);
  const reload = traces.reload;

  const traceList = traces.data?.traces || [];
  const agents = Array.isArray(people.data) ? people.data : [];
  const tracePoints = [...traceList]
    .reverse()
    .map((trace) => ({
      at: trace.startedAt,
      value: Number(trace.durationMs || 0),
      costUsd: Number(trace.costUsd || 0),
      calls: Number(trace.calls || 0),
      errors: Number(trace.errors || 0),
    }));

  useEffect(() => {
    if (!traceList.length) {
      if (selectedId) setSelectedId('');
      return;
    }
    if (!traceList.some((trace) => trace.id === selectedId)) {
      setSelectedId(traceList[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traces.data, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      setStepIndex(-1);
      setPlaying(false);
      return undefined;
    }
    let alive = true;
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    setStepIndex(-1);
    setPlaying(false);
    company
      .trace(selectedId)
      .then((result) => {
        if (alive) setDetail(result);
      })
      .catch((err) => {
        if (alive) setDetailError(err);
      })
      .finally(() => {
        if (alive) setDetailLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedId]);

  const steps = detail?.steps || [];

  useEffect(() => {
    if (!playing || !steps.length) return undefined;
    const timer = window.setTimeout(() => {
      setStepIndex((current) => {
        if (current >= steps.length - 1) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [playing, stepIndex, steps.length]);

  const currentStep = stepIndex >= 0 && stepIndex < steps.length ? steps[stepIndex] : null;
  const progress = steps.length ? Math.max(0, Math.round(((stepIndex + 1) / steps.length) * 100)) : 0;

  const togglePlay = () => {
    if (!steps.length) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (stepIndex < 0 || stepIndex >= steps.length - 1) setStepIndex(0);
    setPlaying(true);
  };

  const stepBy = (delta) => {
    if (!steps.length) return;
    setPlaying(false);
    setStepIndex((current) =>
      Math.min(steps.length - 1, Math.max(-1, (current < 0 && delta > 0 ? -1 : current) + delta)),
    );
  };

  const resetReplay = () => {
    setPlaying(false);
    setStepIndex(-1);
  };

  const jumpToStep = (index) => {
    setPlaying(false);
    setStepIndex(index);
  };

  const refresh = () => {
    reload();
    people.reload();
  };

  return (
    <Shell pathname="/traces">
      <Page
        eyebrow="Setup"
        title="Run traces & replay"
        subtitle="Every company cycle grouped into one replayable timeline: the model calls each agent made, how long they took, retries and errors, the activity logged between them, and how the cycle finished."
        actions={
          <>
            {traces.data ? (
              <span className="soft">
                {traceList.length} trace{traceList.length === 1 ? '' : 's'} shown
              </span>
            ) : null}
            <button type="button" className="btn btn-quiet" onClick={refresh} disabled={traces.loading}>
              Refresh
            </button>
          </>
        }
      >
        <RangeStatsBar sections={['tasks','spend']} />
        <Card className="traces-filters">
          <div className="traces-filter-row">
            <Field label="Outcome">
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Agent">
              <select value={agentId} onChange={(event) => setAgentId(event.target.value)}>
                <option value="">All agents</option>
                {agents.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                    {person.role && person.role !== 'agent' ? ' (' + person.role + ')' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <button
              type="button"
              className="btn btn-ghost btn-sm traces-clear"
              onClick={() => {
                setStatus('');
                setAgentId('');
              }}
              disabled={!status && !agentId}
            >
              Clear filters
            </button>
          </div>
          <p className="traces-hint">
            Traces are cycles identified by their spend and run linkage. A call failure is never hidden: it
            stays in the timeline with its provider, model, latency, retry count and error text, while API
            key ids and secrets are never returned.
          </p>
        </Card>

        {tracePoints.length ? (
          <div className="chart-grid">
            <div className="chart-panel">
              <div className="chart-panel-head">
                <div>
                  <h3>Cycle duration</h3>
                  <p>How long each recent company cycle took, oldest to newest.</p>
                </div>
                <div className="chart-panel-value">
                  {tracePoints.length ? formatDuration(tracePoints[tracePoints.length - 1].value) : '—'}
                </div>
              </div>
              <TrendChart
                points={tracePoints}
                valueKey="value"
                color={(value, point) => (Number(point?.errors || 0) > 0 ? '#e11d48' : '#5b5bf5')}
                label="Recent cycle durations"
                formatTick={(value) => {
                  const n = Number(value);
                  if (!Number.isFinite(n) || n <= 0) return '0';
                  if (n < 60_000) return `${Math.round(n / 1000)}s`;
                  return `${Math.round(n / 60_000)}m`;
                }}
                formatValue={(value, point) => `${formatDuration(value)} · ${point?.calls ?? 0} calls · ${point?.errors ?? 0} errors`}
                formatX={(point) => stepTime(point.at).slice(0, 5)}
                emptyText="No cycles yet"
              />
            </div>

            <div className="chart-panel">
              <div className="chart-panel-head">
                <div>
                  <h3>Calls per cycle</h3>
                  <p>Model calls made in each cycle; red points had failures.</p>
                </div>
                <div className="chart-panel-value">
                  {tracePoints.length ? tracePoints[tracePoints.length - 1].calls : '—'}
                </div>
              </div>
              <TrendChart
                points={tracePoints}
                valueKey="calls"
                color={(value, point) => (Number(point?.errors || 0) > 0 ? '#e11d48' : '#10b981')}
                label="Model calls per cycle"
                formatValue={(value, point) => `${Math.round(value)} calls · ${point?.errors ?? 0} errors`}
                formatX={(point) => stepTime(point.at).slice(0, 5)}
                emptyText="No cycles yet"
              />
            </div>
          </div>
        ) : null}

        <State loading={traces.loading && !traces.data} error={traces.error} onRetry={refresh}>
          {traces.data ? (
            traceList.length ? (
              <div className="traces-layout">
                <Card
                  title="Cycles"
                  subtitle="Newest first. Select one to open its replay."
                  className="traces-side"
                >
                  <div className="traces-list">
                    {traceList.map((trace) => (
                      <TraceRow
                        key={trace.id}
                        trace={trace}
                        active={trace.id === selectedId}
                        onSelect={setSelectedId}
                      />
                    ))}
                  </div>
                </Card>

                <div className="traces-detail">
                  {detailLoading && !detail ? (
                    <Card>
                      <State loading />
                    </Card>
                  ) : null}

                  {detailError ? (
                    <Card>
                      <Notice tone="bad">
                        {detailError.message || 'Could not load that trace.'}
                      </Notice>
                    </Card>
                  ) : null}

                  {detail ? (
                    <>
                      <Card className="traces-overview">
                        <div className="traces-overview-head">
                          <div className="traces-overview-title">
                            <div className="traces-title-line">
                              <h3>{detail.trace.id}</h3>
                              <Badge tone={TONE[String(detail.trace.status || '').toLowerCase()] || 'neutral'}>
                                {statusLabel(detail.trace.status)}
                              </Badge>
                              <Badge tone="neutral">{detail.trace.source}</Badge>
                            </div>
                            <p className="traces-summary">{detail.trace.summary}</p>
                            <span className="soft">
                              Started {shortDate(detail.trace.startedAt)}
                              {detail.trace.runId ? ' | Run ' + detail.trace.runId : ''}
                            </span>
                          </div>
                        </div>

                        <div className="traces-stats">
                          <span>
                            Calls <strong>{detail.trace.calls}</strong>
                          </span>
                          <span>
                            Errors{' '}
                            <strong className={detail.trace.errors > 0 ? 'traces-bad' : ''}>
                              {detail.trace.errors}
                            </strong>
                          </span>
                          <span>
                            Retries <strong>{detail.trace.retries}</strong>
                          </span>
                          <span>
                            Tokens{' '}
                            <strong>
                              {formatTokens(detail.trace.tokensIn)} in / {formatTokens(detail.trace.tokensOut)} out
                            </strong>
                          </span>
                          <span>
                            Cost <strong>{money(detail.trace.costUsd, 4)}</strong>
                          </span>
                          <span>
                            Avg latency <strong>{formatDuration(detail.trace.avgLatencyMs)}</strong>
                          </span>
                          <span>
                            Max latency <strong>{formatDuration(detail.trace.maxLatencyMs)}</strong>
                          </span>
                          <span>
                            Duration <strong>{formatDuration(detail.trace.durationMs)}</strong>
                          </span>
                          <span>
                            Agents <strong>{detail.trace.agentCount}</strong>
                          </span>
                        </div>
                      </Card>

                      <Card
                        title="Replay"
                        subtitle="Step through the cycle in timestamp order: cycle start, each model call, activity logs and the closing run."
                        actions={
                          <span className="soft traces-step-count">
                            {stepIndex >= 0 ? 'Step ' + (stepIndex + 1) : 'Ready'} of {steps.length}
                          </span>
                        }
                      >
                        <div className="traces-replay">
                          <div className="traces-replay-controls">
                            <button
                              type="button"
                              className="btn traces-play-btn"
                              onClick={togglePlay}
                              disabled={!steps.length}
                            >
                              {playing ? 'Pause' : stepIndex >= steps.length - 1 && steps.length ? 'Replay again' : 'Play replay'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => stepBy(-1)}
                              disabled={!steps.length || stepIndex <= 0}
                            >
                              Previous
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => stepBy(1)}
                              disabled={!steps.length || stepIndex >= steps.length - 1}
                            >
                              Next step
                            </button>
                            <button
                              type="button"
                              className="btn btn-quiet btn-sm"
                              onClick={resetReplay}
                              disabled={stepIndex < 0 && !playing}
                            >
                              Reset
                            </button>
                          </div>
                          <div className="traces-progress" aria-hidden="true">
                            <span style={{ width: progress + '%' }} />
                          </div>
                          {currentStep ? (
                            <div className={'traces-current traces-current--' + currentStep.type}>
                              <div className="traces-current-top">
                                <Badge tone={currentStep.type === 'call' && currentStep.call?.status === 'error' ? 'bad' : 'neutral'}>
                                  {currentStep.type === 'call'
                                    ? 'Model call'
                                    : currentStep.type === 'activity'
                                      ? 'Agent log'
                                      : 'Cycle ' + currentStep.phase}
                                </Badge>
                                <span className="soft">
                                  {stepTime(currentStep.at)} | +{formatOffset(currentStep.offsetMs)}
                                </span>
                              </div>
                              <strong>{currentStep.label}</strong>
                              {currentStep.detail ? <p>{currentStep.detail}</p> : null}
                              {currentStep.call ? (
                                <div className="traces-call-facts">
                                  <span>
                                    {currentStep.call.agentName || currentStep.call.agentUsername || 'Agent'}
                                  </span>
                                  <span>{currentStep.call.providerName}{currentStep.call.model ? ' / ' + currentStep.call.model : ''}</span>
                                  <span>{formatDuration(currentStep.call.latencyMs)}</span>
                                  <span>{currentStep.call.tokens} tokens</span>
                                  <span>{money(currentStep.call.costUsd, 4)}</span>
                                  {currentStep.call.retryCount > 0 ? (
                                    <span>{currentStep.call.retryCount} retry attempt(s)</span>
                                  ) : null}
                                  {currentStep.call.estimated ? <span>estimated usage</span> : null}
                                </div>
                              ) : null}
                              {currentStep.call?.error ? (
                                <p className="traces-error-text">{currentStep.call.error}</p>
                              ) : null}
                              {currentStep.run?.detail ? (
                                <pre className="traces-json">{JSON.stringify(currentStep.run.detail, null, 2)}</pre>
                              ) : null}
                            </div>
                          ) : (
                            <p className="traces-replay-hint">
                              Press <strong>Play replay</strong> or pick any step in the timeline below to inspect it.
                            </p>
                          )}
                        </div>

                        <ol className="traces-steps">
                          {steps.map((step) => {
                            const reached = step.index <= stepIndex;
                            const active = step.index === stepIndex;
                            return (
                              <li key={step.index}>
                                <button
                                  type="button"
                                  className={
                                    'trace-step trace-step--' + step.type +
                                    (active ? ' is-active' : '') +
                                    (reached ? ' is-reached' : '')
                                  }
                                  onClick={() => jumpToStep(step.index)}
                                >
                                  <span className="trace-step-dot" aria-hidden="true" />
                                  <span className="trace-step-body">
                                    <span className="trace-step-top">
                                      <span className="trace-step-kind">
                                        {step.type === 'call'
                                          ? 'Call'
                                          : step.type === 'activity'
                                            ? 'Log'
                                            : 'Cycle'}
                                      </span>
                                      <span className="trace-step-offset">+{formatOffset(step.offsetMs)}</span>
                                      <span className="trace-step-time">{stepTime(step.at)}</span>
                                      {step.type === 'call' && step.call?.status === 'error' ? (
                                        <Badge tone="bad">failed</Badge>
                                      ) : null}
                                      {step.type === 'call' && step.call?.retryCount > 0 ? (
                                        <Badge tone="warn">{step.call.retryCount} retries</Badge>
                                      ) : null}
                                    </span>
                                    <strong className="trace-step-label">{step.label}</strong>
                                    {step.detail ? <span className="trace-step-detail">{step.detail}</span> : null}
                                    {step.call?.error ? (
                                      <span className="trace-step-error">{step.call.error}</span>
                                    ) : null}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ol>
                      </Card>

                      <Card
                        title="Model calls"
                        subtitle="Per-call rows recorded during this trace. Usage marked estimated means the provider did not report tokens."
                      >
                        {detail.calls.length ? (
                          <div className="table-wrap">
                            <table className="traces-calls-table">
                              <thead>
                                <tr>
                                  <th>At</th>
                                  <th>Agent</th>
                                  <th>Action</th>
                                  <th>Provider / model</th>
                                  <th>Latency</th>
                                  <th>Tokens</th>
                                  <th>Cost</th>
                                  <th>Status</th>
                                  <th>Retries</th>
                                  <th>Error</th>
                                </tr>
                              </thead>
                              <tbody>
                                {detail.calls.map((call) => (
                                  <tr key={call.id}>
                                    <td className="soft">{stepTime(call.createdAt)}</td>
                                    <td>{call.agentName || call.agentUsername || <span className="soft">Unknown</span>}</td>
                                    <td><code>{call.action}</code></td>
                                    <td>
                                      <span>{call.providerName}</span>
                                      {call.model ? <span className="soft"> / {call.model}</span> : null}
                                    </td>
                                    <td>{formatDuration(call.latencyMs)}</td>
                                    <td>{formatTokens(call.tokensIn)} / {formatTokens(call.tokensOut)}</td>
                                    <td>{money(call.costUsd, 4)}</td>
                                    <td>
                                      <Badge tone={call.status === 'error' ? 'bad' : 'good'}>
                                        {call.status === 'error' ? 'Error' : 'OK'}
                                      </Badge>
                                      {call.estimated ? <span className="soft traces-est"> est.</span> : null}
                                    </td>
                                    <td>{call.retryCount}</td>
                                    <td className="traces-error-cell">{call.error || <span className="soft">-</span>}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className="empty">
                            This trace has no model-call rows. It is a cycle run recorded without spend linkage.
                          </div>
                        )}
                      </Card>

                      {detail.runs.length ? (
                        <Card
                          title="Cycle runs"
                          subtitle="Company run rows linked to this trace. The newest run decides the trace status and summary."
                        >
                          <div className="traces-runs">
                            {detail.runs.map((run) => (
                              <div key={run.id} className="traces-run">
                                <div className="traces-run-head">
                                  <Badge tone={TONE[String(run.status || '').toLowerCase()] || 'neutral'}>
                                    {statusLabel(run.status)}
                                  </Badge>
                                  <strong>{run.summary || 'Cycle run'}</strong>
                                  <span className="soft">{shortDate(run.createdAt)}</span>
                                </div>
                                <code className="trace-row-id">{run.id}</code>
                                {run.detail ? (
                                  <pre className="traces-json">{JSON.stringify(run.detail, null, 2)}</pre>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        </Card>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>
            ) : (
              <Card>
                <div className="empty">
                  <strong>No traces match these filters.</strong>
                  <small>
                    Traces appear once a company cycle has linked model calls or a cycle run row. Clear the
                    filters or wait for the next cycle.
                  </small>
                  {status || agentId ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setStatus('');
                        setAgentId('');
                      }}
                    >
                      Clear filters
                    </button>
                  ) : null}
                </div>
              </Card>
            )
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
