'use client';

import { useEffect, useRef, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Notice, Page, State, Stat, money, relativeTime, useApi } from '@/components/Ui';
import { TrendChart } from '@/components/Charts';
import { company } from '@/lib/api';

function todayIst() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function formatDay(day) {
  if (!day) return '—';
  const date = new Date(`${day}T00:00:00+05:30`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export default function ReportsPage() {
  const [role, setRole] = useState('ceo');
  const [day, setDay] = useState(todayIst());
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState(null);
  const report = useApi(() => company.dailyReport(day, role), [day, role]);
  const days = useApi(() => company.reportDays(21), []);
  const trends = useApi(() => company.reportTrends(21, role), [role]);
  const mounted = useRef(true);
  const autoTried = useRef(new Set());

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const generate = async (force = true) => {
    setGenerating(true);
    setMessage(null);
    try {
      await company.generateDailyReport({ day, role, force });
      await Promise.all([report.reload(), days.reload()]);
    } catch (error) {
      setMessage(error.message);
    } finally {
      if (mounted.current) setGenerating(false);
    }
  };

  // Opening a day for the first time writes its report automatically, once.
  useEffect(() => {
    if (report.loading || !report.data || report.data.report) return;
    const key = `${day}:${role}`;
    if (autoTried.current.has(key)) return;
    autoTried.current.add(key);
    setGenerating(true);
    (async () => {
      try {
        await company.generateDailyReport({ day, role, force: false });
        if (mounted.current) await Promise.all([report.reload(), days.reload()]);
      } catch (error) {
        if (mounted.current) setMessage(error.message);
      } finally {
        if (mounted.current) setGenerating(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report.loading, report.data, day, role]);

  const data = report.data;
  const metrics = data?.metrics;
  const narrative = data?.report;
  const leaderName = role === 'ceo' ? 'CEO' : 'Manager';

  return (
    <Shell pathname="/reports">
      <Page
        eyebrow="End of day"
        title="Daily report"
        subtitle="What the CEO and Manager did today, what shipped, and every error or problem that needs your attention — written in plain language."
        actions={
          <>
            <input
              type="date"
              value={day}
              max={todayIst()}
              onChange={(e) => setDay(e.target.value || todayIst())}
              aria-label="Report day"
              style={{ width: 170, maxWidth: '100%' }}
            />
            <button type="button" className="btn" onClick={() => generate(true)} disabled={generating}>
              {generating ? 'Writing…' : 'Write report now'}
            </button>
          </>
        }
      >
        <RangeStatsBar sections={['blogs','images','spend']} />
        <div className="row-actions" style={{ marginBottom: 16 }}>
          <div className="tabs" style={{ marginBottom: 0 }}>
            {['ceo', 'manager'].map((value) => (
              <button
                key={value}
                type="button"
                className={`tab${role === value ? ' is-active' : ''}`}
                onClick={() => setRole(value)}
              >
                {value === 'ceo' ? 'CEO report' : 'Manager report'}
              </button>
            ))}
          </div>
          <span className="soft" style={{ fontSize: 12.5 }}>
            {formatDay(day)}
          </span>
        </div>

        {message ? <Notice tone="bad">{message}</Notice> : null}

        <State loading={report.loading} error={report.error} onRetry={report.reload}>
          {data ? (
            <>
              <Card
                title={`${leaderName}’s summary`}
                subtitle={
                  narrative
                    ? `Written ${relativeTime(narrative.updatedAt)}${narrative.generatedBy ? ` · by ${narrative.generatedBy}` : ''}`
                    : 'Writing the plain-language summary for this day…'
                }
              >
                {narrative ? (
                  <>
                    <p className="report-summary">{narrative.summary}</p>
                    <div className="split" style={{ marginTop: 16 }}>
                      <div>
                        <h3 className="report-heading">What got done</h3>
                        {narrative.highlights?.length ? (
                          <ul className="report-list">
                            {narrative.highlights.map((item, index) => (
                              <li key={`h-${index}`}>{item}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="soft">Nothing notable shipped today.</p>
                        )}
                      </div>
                      <div>
                        <h3 className="report-heading">Problems &amp; decisions</h3>
                        {narrative.problems?.length ? (
                          <ul className="report-list report-list--bad">
                            {narrative.problems.map((item, index) => (
                              <li key={`p-${index}`}>{item}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="soft">Nothing went wrong today.</p>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="empty" role="status" aria-live="polite">
                    <span className="spinner" aria-hidden="true" />
                    {generating ? 'Writing the report…' : 'No report yet for this day.'}
                  </div>
                )}
              </Card>

              <div className="chart-grid" style={{ marginTop: 14 }}>
                <div className="chart-panel">
                  <div className="chart-panel-head">
                    <div>
                      <h3>Spend by report day</h3>
                      <p>Saved daily report spend over the last 21 days.</p>
                    </div>
                    <div className="chart-panel-value">{money(trends.data?.[trends.data.length - 1]?.spendUsd || 0, 2)}</div>
                  </div>
                  <TrendChart
                    points={trends.data || []}
                    valueKey="spendUsd"
                    color="#5b5bf5"
                    label="Daily report spend trend"
                    formatValue={(value, point) => `${money(value, 2)} · ${Number(point?.tokens || 0).toLocaleString()} tokens`}
                    formatX={(point) => String(point.at || '').slice(5)}
                    emptyText="No saved report history yet"
                  />
                </div>
                <div className="chart-panel">
                  <div className="chart-panel-head">
                    <div>
                      <h3>Published vs errors</h3>
                      <p>Work shipped and problems logged per report day.</p>
                    </div>
                    <div className="chart-panel-value">{Number(trends.data?.[trends.data.length - 1]?.errors || 0)}<small>errors</small></div>
                  </div>
                  <TrendChart
                    points={trends.data || []}
                    valueKey="published"
                    color={(value, point) => (Number(point?.errors || 0) > 0 ? '#e11d48' : '#10b981')}
                    label="Published items and error days"
                    formatValue={(value, point) => `${Math.round(value)} published · ${Number(point?.errors || 0)} errors`}
                    formatX={(point) => String(point.at || '').slice(5)}
                    emptyText="No saved report history yet"
                  />
                </div>
              </div>

              {metrics ? (
                <div className="grid grid-4" style={{ marginTop: 18 }}>
                  <Stat
                    label="Published"
                    value={metrics.tasks.published + metrics.blogs.published + metrics.courses.published}
                    note={`${metrics.blogs.published} blog(s) · ${metrics.courses.published} course(s)`}
                    tone={metrics.tasks.published + metrics.blogs.published + metrics.courses.published ? 'good' : undefined}
                  />
                  <Stat
                    label="In progress"
                    value={metrics.tasks.inReview + metrics.tasks.assigned}
                    note={`${metrics.tasks.created} created today`}
                  />
                  <Stat label="Research approved" value={metrics.research.approved} note={`${metrics.research.submitted} submitted`} />
                  <Stat
                    label="Errors"
                    value={metrics.errors.length}
                    note={`${metrics.warnings.length} warning(s)`}
                    tone={metrics.errors.length ? 'bad' : metrics.warnings.length ? 'warn' : 'good'}
                  />
                  <Stat label="Spend today" value={money(metrics.spend.usd, 2)} note={`${Number(metrics.spend.tokens || 0).toLocaleString()} tokens`} />
                  <Stat label="Waiting for you" value={metrics.approvals.pending} note="pending approvals" tone={metrics.approvals.pending ? 'warn' : 'good'} />
                  <Stat label="Company cycles" value={metrics.cycles.length} note="ran today" />
                  <Stat label="Messages" value={metrics.messages} note="owner ↔ leaders" />
                </div>
              ) : null}

              <div className="split" style={{ marginTop: 18 }}>
                <Card title="Errors &amp; warnings today" subtitle="Every problem the system logged, newest first.">
                  {metrics?.errors?.length || metrics?.warnings?.length ? (
                    <ul className="timeline">
                      {[...(metrics.errors || []).map((row) => ({ ...row, level: 'error' })), ...(metrics.warnings || []).map((row) => ({ ...row, level: 'warn' }))]
                        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
                        .slice(0, 25)
                        .map((row, index) => (
                          <li key={`${row.createdAt}-${index}`}>
                            <time>{relativeTime(row.createdAt)}</time>
                            <span>
                              <span className={`level level-${row.level}`}>{row.level}</span>
                              {row.message}
                            </span>
                          </li>
                        ))}
                    </ul>
                  ) : (
                    <div className="empty">No errors or warnings were logged today.</div>
                  )}
                </Card>

                <div>
                  <Card title="Company runs" subtitle="Cycles and research scans recorded today.">
                    {metrics?.cycles?.length ? (
                      <ul className="listing">
                        {metrics.cycles.map((run, index) => (
                          <li key={`${run.createdAt}-${index}`}>
                            <span className="listing-main">
                              <strong>{run.kind}</strong>
                              <small>{run.summary || run.status}</small>
                            </span>
                            <Badge tone={run.status === 'error' ? 'bad' : run.status === 'skipped' ? 'warn' : 'good'}>
                              {run.status}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="soft">No company runs recorded on this day.</p>
                    )}
                  </Card>

                  <Card title="Recent report days" subtitle="Jump to another day.">
                    {days.data?.length ? (
                      <div className="tabs" style={{ marginBottom: 0 }}>
                        {days.data.map((row) => (
                          <button
                            key={row.day}
                            type="button"
                            className={`tab${row.day === day ? ' is-active' : ''}`}
                            onClick={() => setDay(row.day)}
                          >
                            {row.day}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="soft">Reports will appear here once the first one is written.</p>
                    )}
                  </Card>
                </div>
              </div>
            </>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
