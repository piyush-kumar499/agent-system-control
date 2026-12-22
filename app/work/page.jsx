'use client';

import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Field, Notice, Page, Stat, State, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Live work.
 *
 * What every agent is doing right now, how long it has been in that step,
 * whether the worker or company loop has let it slip past a sane window, and
 * a per-row instruction box that dispatches an instruction task to the agent
 * (same pattern as blog-ops). Polls while the tab is visible.
 */

const STATE_LABEL = {
  working: 'Working',
  waiting: 'Waiting on image',
  parked: 'Parked — auto-resume',
  review: 'In review',
  queued: 'Queued',
  idle: 'Idle',
  paused: 'Paused',
};

const STATE_TONE = {
  working: 'good',
  waiting: 'warn',
  parked: 'warn',
  review: 'warn',
  queued: 'neutral',
  idle: 'neutral',
  paused: 'bad',
};

const FAILURE_LABEL = {
  limit: 'Daily/rate limit',
  connection: 'Connection issue',
  provider: 'Provider/key unavailable',
};

function formatAge(ms) {
  if (ms === null || ms === undefined) return 'unknown';
  if (ms < 60_000) return Math.max(1, Math.round(ms / 1000)) + 's';
  if (ms < 3_600_000) return Math.round(ms / 60_000) + 'm';
  if (ms < 86_400_000) return Math.round(ms / 3_600_000) + 'h';
  return Math.round(ms / 86_400_000) + 'd';
}

function thresholdFor(agent, thresholds) {
  if (!thresholds || !agent?.current) return null;
  if (agent.state === 'parked') return null;
  if (agent.state === 'waiting' && agent.current.providerWait) return null;
  if (agent.current.kind === 'work') {
    if (agent.state === 'queued') return thresholds.queueStuckMs;
    return thresholds.workStuckMs;
  }
  if (agent.current.status === 'waiting') return thresholds.waitingStuckMs;
  if (agent.current.status === 'review') return thresholds.reviewStuckMs;
  return thresholds.assignedStuckMs;
}

export default function WorkPage() {
  const live = useApi(() => company.liveWork(), []);
  const control = useApi(() => company.workControl(), []);
  const [drafts, setDrafts] = useState({});
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [controlBusy, setControlBusy] = useState('');
  const [controlNotice, setControlNotice] = useState('');
  const [controlError, setControlError] = useState('');
  const [limitDraft, setLimitDraft] = useState({ concurrency: '', taskIntakePerCycle: '' });

  useEffect(() => {
    const limits = control.data?.limits;
    if (!limits) return;
    setLimitDraft({
      concurrency: limits.concurrency ? String(limits.concurrency) : '',
      taskIntakePerCycle: limits.taskIntakePerCycle ? String(limits.taskIntakePerCycle) : '',
    });
  }, [control.data?.limits?.concurrency, control.data?.limits?.taskIntakePerCycle]);

  const reload = live.reload;
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) reload();
    }, 8_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const data = live.data;
  const agents = data?.agents || [];
  const summary = data?.summary || {};
  const thresholds = data?.thresholds || null;

  const send = async (event, agent) => {
    event.preventDefault();
    const text = String(drafts[agent.id] || '').trim();
    if (!text) return;
    setBusyId(agent.id);
    setError('');
    setNotice('');
    try {
      const result = await company.instructWork({ agentId: agent.id, body: text });
      const taskId = result?.taskIds?.[0];
      setNotice(
        'Instruction queued for ' + agent.name + (taskId ? ' (task ' + String(taskId).slice(0, 8) + ').' : '.'),
      );
      setDrafts((current) => ({ ...current, [agent.id]: '' }));
      await live.reload();
    } catch (err) {
      setError(err?.message || 'Could not dispatch the instruction.');
    } finally {
      setBusyId('');
    }
  };

  const runControl = async (actionName, operation, message) => {
    setControlBusy(actionName);
    setControlError('');
    setControlNotice('');
    try {
      await operation();
      setControlNotice(message);
      await Promise.all([control.reload(), live.reload()]);
    } catch (err) {
      setControlError(err?.message || 'Could not update the work controls.');
    } finally {
      setControlBusy('');
    }
  };

  const pauseAll = () =>
    runControl(
      'pause',
      () => company.pauseWork({ scope: 'all', reason: 'Paused from Work controls' }),
      'All work is paused. In-flight work is parked and will resume exactly where it left off.',
    );

  const resumeAll = () =>
    runControl(
      'resume',
      () => company.resumeWork({ scope: 'all' }),
      'Work resumed. Parked tasks, agent work and image requests returned to their previous step.',
    );

  const reduceWork = (event) => {
    event.preventDefault();
    const concurrency = Math.max(0, Math.round(Number(limitDraft.concurrency) || 0));
    const taskIntakePerCycle = Math.max(0, Math.round(Number(limitDraft.taskIntakePerCycle) || 0));
    const message =
      concurrency || taskIntakePerCycle
        ? `Workload limits applied: ${concurrency ? `${concurrency} concurrent agent${concurrency === 1 ? '' : 's'}` : 'unchanged concurrency'}, ${taskIntakePerCycle ? `${taskIntakePerCycle} tasks per cycle` : 'unchanged task intake'}.`
        : 'Workload limits cleared. The company is back to its normal concurrency and task intake.';
    runControl(
      'reduce',
      () => company.reduceWorkload({ concurrency, taskIntakePerCycle, reason: 'Adjusted from Work controls' }),
      message,
    );
  };

  return (
    <Shell pathname="/work">
      <Page
        eyebrow="Team"
        title="Live work"
        subtitle="What every agent is doing right now, how long the step has taken, stuck detection, and a direct instruction box on each row."
        actions={
          <>
            {data ? <span className="soft health-checked">Checked {relativeTime(data.checkedAt)} · auto-refresh 8s</span> : null}
            <button type="button" className="btn btn-quiet" onClick={() => live.reload()} disabled={live.loading}>
              Refresh
            </button>
          </>
        }
      >
        <RangeStatsBar sections={['tasks']} />
        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <State loading={live.loading} error={live.error} onRetry={() => live.reload()}>
          {data ? (
            <>
              {Number(summary.stuck || 0) > 0 ? (
                <Notice tone="bad">
                  {summary.stuck} agent{summary.stuck === 1 ? ' has' : 's have'} work sitting past the expected window. Check the row{summary.stuck === 1 ? '' : 's'} marked
                  Stuck below, or send an instruction to unblock it.
                </Notice>
              ) : null}

              <div className="grid grid-4 ops-stats">
                <Stat
                  label="Active now"
                  value={String(Number(summary.working || 0) + Number(summary.queued || 0))}
                  note={
                    Number(summary.queued || 0) +
                    ' queued · ' +
                    Number(summary.working || 0) +
                    ' running · ' +
                    Number(summary.idle || 0) +
                    ' idle'
                  }
                  tone={Number(summary.working || 0) > 0 ? 'good' : undefined}
                />
                <Stat
                  label="Waiting & review"
                  value={String(Number(summary.waiting || 0) + Number(summary.review || 0))}
                  note={Number(summary.waiting || 0) + ' waiting on image · ' + Number(summary.review || 0) + ' in review'}
                />
                <Stat
                  label="Parked"
                  value={String(Number(summary.parked || 0))}
                  note="Provider/limit wait · auto-resume, progress kept"
                  tone={Number(summary.parked || 0) > 0 ? 'warn' : undefined}
                />
                <Stat
                  label="Stuck"
                  value={String(Number(summary.stuck || 0))}
                  note={
                    Number(summary.stuck || 0) > 0
                      ? 'Past the expected step window'
                      : Number(summary.paused || 0) + ' paused · ' + Number(summary.total || 0) + ' agents total'
                  }
                  tone={Number(summary.stuck || 0) > 0 ? 'bad' : 'good'}
                />
              </div>

              <Card
                className="work-controls"
                title="Work controls"
                subtitle="Pause all work resumably, resume where each item left off, or cap how much the company runs at once."
                actions={
                  control.data?.paused ? (
                    <Badge tone="bad">Paused</Badge>
                  ) : (
                    <Badge tone="good">Running</Badge>
                  )
                }
              >
                {controlNotice ? <Notice tone="ok">{controlNotice}</Notice> : null}
                {controlError ? <Notice tone="bad">{controlError}</Notice> : null}
                {control.error ? <Notice tone="bad">{control.error.message || 'Could not load work controls.'}</Notice> : null}
                {control.loading && !control.data ? (
                  <p className="soft work-controls-loading">Loading work controls...</p>
                ) : null}
                {control.data ? (
                  <>
                    <div className="work-controls-status">
                      {control.data.paused ? (
                        <span>
                          Company work is <strong>paused</strong>
                          {control.data.reason ? `: ${control.data.reason}` : '.'}
                          {control.data.pausedBy ? ` Paused by ${control.data.pausedBy}.` : ''}
                        </span>
                      ) : (
                        <span>
                          Company work is running.
                          {control.data.imagesPaused ? ' The image queue is paused.' : ''}
                        </span>
                      )}
                      {control.data.limits?.concurrency ? (
                        <Badge tone="warn">Max {control.data.limits.concurrency} concurrent</Badge>
                      ) : null}
                      {control.data.limits?.taskIntakePerCycle ? (
                        <Badge tone="warn">{control.data.limits.taskIntakePerCycle} tasks per cycle</Badge>
                      ) : null}
                    </div>
                    <div className="work-controls-grid">
                      <div className="work-controls-actions">
                        {control.data.paused ? (
                          <button
                            type="button"
                            className="btn"
                            onClick={resumeAll}
                            disabled={Boolean(controlBusy)}
                          >
                            {controlBusy === 'resume' ? 'Resuming...' : 'Resume all work'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={pauseAll}
                            disabled={Boolean(controlBusy)}
                          >
                            {controlBusy === 'pause' ? 'Pausing...' : 'Pause all work (resumable)'}
                          </button>
                        )}
                      </div>
                      <form className="work-controls-limits" onSubmit={reduceWork}>
                        <Field label="Max concurrent agents" hint="0 = no cap">
                          <input
                            inputMode="numeric"
                            value={limitDraft.concurrency}
                            onChange={(event) =>
                              setLimitDraft((current) => ({ ...current, concurrency: event.target.value }))
                            }
                            placeholder="0"
                            aria-label="Maximum concurrent agents"
                          />
                        </Field>
                        <Field label="Tasks accepted per cycle" hint="0 = no cap">
                          <input
                            inputMode="numeric"
                            value={limitDraft.taskIntakePerCycle}
                            onChange={(event) =>
                              setLimitDraft((current) => ({
                                ...current,
                                taskIntakePerCycle: event.target.value,
                              }))
                            }
                            placeholder="0"
                            aria-label="Tasks accepted per cycle"
                          />
                        </Field>
                        <button type="submit" className="btn btn-sm" disabled={Boolean(controlBusy)}>
                          {controlBusy === 'reduce' ? 'Saving...' : 'Apply limits'}
                        </button>
                      </form>
                    </div>
                  </>
                ) : null}
              </Card>

              <Card
                title="Agents right now"
                subtitle="Stuck rows float to the top. The bar shows how much of the step's expected window has been used; an instruction mentions the agent's @username automatically."
              >
                {agents.length ? (
                  <div className="work-list">
                    {agents.map((agent) => {
                      const threshold = thresholdFor(agent, thresholds);
                      const age = Number(agent.current?.ageMs);
                      const pct = threshold && Number.isFinite(age) ? age / threshold : 0;
                      const barClass =
                        'work-progress-fill' + (pct >= 1 ? ' is-stuck' : pct >= 0.8 ? ' is-warn' : '');
                      const draft = drafts[agent.id] || '';
                      return (
                        <div className={'work-row' + (agent.stuck ? ' is-stuck' : '')} key={agent.id}>
                          <div className="work-row-head">
                            <div className="work-who">
                              <strong>{agent.name}</strong>
                              {agent.username ? <span className="work-handle">@{agent.username}</span> : null}
                              <Badge tone="neutral">{agent.title || agent.role}</Badge>
                              {agent.status && agent.status !== 'active' ? <Badge tone="bad">{agent.status}</Badge> : null}
                            </div>
                            <div className="work-row-badges">
                              {agent.unreadNotifications ? (
                                <Badge tone="warn">{agent.unreadNotifications} unread</Badge>
                              ) : null}
                              {agent.queued ? <Badge tone="neutral">{agent.queued} queued</Badge> : null}
                              <Badge tone={STATE_TONE[agent.state] || 'neutral'}>
                                {STATE_LABEL[agent.state] || agent.state}
                              </Badge>
                              {agent.stuck ? <Badge tone="bad">Stuck</Badge> : null}
                            </div>
                          </div>

                          <div className="work-current">
                            {agent.current ? (
                              <>
                                <div className="work-now">
                                  <span className="work-kind">
                                    {agent.current.kind === 'work' ? 'Agent work' : 'Task'} · {agent.current.type}
                                  </span>
                                  <strong>{agent.current.title}</strong>
                                  {agent.current.status ? <Badge tone="neutral">{agent.current.status}</Badge> : null}
                                </div>
                                {agent.current.detail ? <p className="work-detail">{agent.current.detail}</p> : null}
                                {threshold ? (
                                  <div className="work-progress" title="Time used in this step vs expected window">
                                    <div className={barClass} style={{ width: Math.min(100, Math.round(pct * 100)) + '%' }} />
                                  </div>
                                ) : null}
                                <div className="work-meta">
                                  <span>In this step {formatAge(agent.current.ageMs)}</span>
                                  <span>Since {relativeTime(agent.current.since)}</span>
                                  {threshold ? <span>Window {formatAge(threshold)}</span> : null}
                                  {agent.current.providerWait ? (
                                    <Badge tone="warn">provider wait</Badge>
                                  ) : null}
                                  {agent.current.failureKind ? (
                                    <span>{FAILURE_LABEL[agent.current.failureKind] || agent.current.failureKind}</span>
                                  ) : null}
                                  {agent.current.resumeAt ? (
                                    <span>Auto-resume {new Date(agent.current.resumeAt).toLocaleString()}</span>
                                  ) : null}
                                  {agent.current.attempts ? (
                                    <span>
                                      {agent.current.attempts} attempt{agent.current.attempts === 1 ? '' : 's'}
                                    </span>
                                  ) : null}
                                  {agent.current.ownerNotifiedAt ? (
                                    <span>Owner notified {relativeTime(agent.current.ownerNotifiedAt)}</span>
                                  ) : null}
                                  {agent.lastActivityAt ? (
                                    <span>Last activity {relativeTime(agent.lastActivityAt)}</span>
                                  ) : null}
                                </div>
                                {agent.current.reason &&
                                agent.current.reason !== agent.current.detail &&
                                agent.state !== 'parked' ? (
                                  <p className="work-detail">{agent.current.reason}</p>
                                ) : null}
                              </>
                            ) : (
                              <div className="work-idle">
                                {agent.status === 'active'
                                  ? 'Idle — no active work or assigned task.'
                                  : 'Agent is ' + agent.status + '.'}
                                {agent.lastActivityAt
                                  ? ' Last activity ' +
                                    relativeTime(agent.lastActivityAt) +
                                    (agent.lastActivityMessage ? ': ' + agent.lastActivityMessage : '')
                                  : ''}
                              </div>
                            )}
                          </div>

                          {agent.stuck ? <div className="work-stuck">Stuck: {agent.stuck.reason}</div> : null}

                          <form className="work-instruct" onSubmit={(event) => send(event, agent)}>
                            <input
                              type="text"
                              value={draft}
                              maxLength={4000}
                              onChange={(event) =>
                                setDrafts((current) => ({ ...current, [agent.id]: event.target.value }))
                              }
                              placeholder={'Dispatch an instruction to ' + agent.name + '…'}
                              aria-label={'Instruction for ' + agent.name}
                            />
                            <button
                              type="submit"
                              className="btn btn-sm"
                              disabled={busyId === agent.id || !draft.trim()}
                            >
                              {busyId === agent.id ? 'Sending…' : 'Instruct'}
                            </button>
                          </form>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="empty">No agents yet. Hire an agent from the Agents page.</div>
                )}
              </Card>
            </>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
