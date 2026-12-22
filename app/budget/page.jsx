'use client';

import { useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Field, Notice, Page, Stat, State, money, useApi } from '@/components/Ui';
import { TrendChart } from '@/components/Charts';
import { company } from '@/lib/api';

/*
 * Budget & spend.
 *
 * The monthly figure is standing policy: saving it updates the current month
 * and every month after it. Per-agent caps are a soft signal (the worker still
 * runs; the Manager rebalances), so they are shown against actual spend
 * rather than presented as a hard lock.
 */

function monthLabel(month) {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) return month || 'this month';
  const date = new Date(String(month) + '-01T00:00:00.000Z');
  if (Number.isNaN(date.getTime())) return String(month);
  return date.toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function DailyChart({ days, projection }) {
  const count = Number(projection?.daysInMonth) || 31;
  const byDay = new Map();
  for (const row of days || []) {
    const dayNumber = Number(String(row.day || '').slice(8, 10));
    if (dayNumber >= 1 && dayNumber <= count) byDay.set(dayNumber, row);
  }
  const series = [];
  for (let day = 1; day <= count; day += 1) {
    const row = byDay.get(day);
    series.push({
      day,
      costUsd: Number(row?.costUsd || 0),
      calls: Number(row?.calls || 0),
      errors: Number(row?.errors || 0),
    });
  }
  const max = Math.max(0.0001, ...series.map((point) => point.costUsd));
  const W = 620;
  const H = 170;
  const padLeft = 4;
  const padRight = 4;
  const padTop = 14;
  const padBottom = 24;
  const plotW = W - padLeft - padRight;
  const plotH = H - padTop - padBottom;
  const step = plotW / count;
  const barWidth = Math.max(2, step - 2);
  const ticks = [1, Math.ceil(count / 2), count];
  return (
    <svg className="budget-chart" viewBox="0 0 620 170" role="img" aria-label="Daily spend this month">
      <line x1={padLeft} y1={H - padBottom} x2={W - padRight} y2={H - padBottom} className="budget-axis" />
      {series.map((point) => {
        const height = point.costUsd > 0 ? Math.max(3, (point.costUsd / max) * plotH) : 0;
        const x = padLeft + (point.day - 1) * step + (step - barWidth) / 2;
        const y = H - padBottom - height;
        return (
          <rect
            key={point.day}
            x={x}
            y={y}
            width={barWidth}
            height={height}
            rx={Math.min(3, barWidth / 2)}
            className={point.errors ? 'budget-bar is-error' : 'budget-bar'}
          >
            <title>{'Day ' + point.day + ': ' + money(point.costUsd, 4) + ' across ' + point.calls + ' call(s)'}</title>
          </rect>
        );
      })}
      {ticks.map((day) => (
        <text
          key={day}
          x={padLeft + (day - 0.5) * step}
          y={H - 6}
          textAnchor="middle"
          className="budget-axis-label"
        >
          {day}
        </text>
      ))}
    </svg>
  );
}

export default function BudgetPage() {
  const budget = useApi(() => company.budget(), []);
  const people = useApi(() => company.people(), []);
  const [month, setMonth] = useState('');
  const trends = useApi(() => company.budgetTrends(month), [month]);
  const [monthly, setMonthly] = useState('');
  const [capDrafts, setCapDrafts] = useState({});
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!budget.data) return;
    setMonthly(String(budget.data.budgetUsd ?? ''));
    const next = {};
    for (const [id, cap] of Object.entries(budget.data.caps || {})) next[id] = String(cap);
    setCapDrafts(next);
  }, [budget.data]);

  const activeMonth = trends.data?.month || budget.data?.month || '';
  const projection = trends.data?.projection || budget.data?.projection || null;
  const budgetUsd = Number(trends.data?.budgetUsd ?? budget.data?.budgetUsd ?? 0);
  const dayPoints = useMemo(
    () =>
      (trends.data?.days || [])
        .map((row) => ({
          at: row.day,
          value: Number(row.costUsd || 0),
          calls: Number(row.calls || 0),
          errors: Number(row.errors || 0),
        }))
        .sort((a, b) => String(a.at).localeCompare(String(b.at))),
    [trends.data],
  );

  const spendByAgent = useMemo(() => {
    const map = {};
    for (const row of trends.data?.byAgent || []) map[row.agentId] = row;
    return map;
  }, [trends.data]);

  const agentRows = useMemo(() => {
    return (people.data || [])
      .map((person) => ({
        ...person,
        spentUsd: Number(spendByAgent[person.id]?.costUsd || 0),
        calls: Number(spendByAgent[person.id]?.calls || 0),
        errors: Number(spendByAgent[person.id]?.errors || 0),
      }))
      .sort(
        (a, b) =>
          b.spentUsd - a.spentUsd || String(a.name || '').localeCompare(String(b.name || '')),
      );
  }, [people.data, spendByAgent]);

  const saveMonthly = async (event) => {
    event.preventDefault();
    const value = Number(monthly === '' ? 0 : monthly);
    if (!Number.isFinite(value) || value < 0) {
      setError('Enter a monthly budget of 0 or more.');
      setNotice(null);
      return;
    }
    setBusy('monthly');
    setError(null);
    setNotice(null);
    try {
      await company.setBudget({ budgetUsd: value });
      setNotice('Monthly budget saved.');
      await Promise.all([budget.reload(), trends.reload()]);
    } catch (err) {
      setError(err?.message || 'Could not save the budget.');
    } finally {
      setBusy('');
    }
  };

  const saveCap = async (person) => {
    const raw = capDrafts[person.id];
    const value = Number(raw === '' || raw === undefined ? 0 : raw);
    if (!Number.isFinite(value) || value < 0) {
      setError('Caps must be 0 or more.');
      setNotice(null);
      return;
    }
    setBusy(person.id);
    setError(null);
    setNotice(null);
    try {
      await company.setBudget({ agentId: person.id, capUsd: value });
      setNotice('Cap saved for ' + person.name + '.');
      await Promise.all([budget.reload(), trends.reload()]);
    } catch (err) {
      setError(err?.message || 'Could not save that cap.');
    } finally {
      setBusy('');
    }
  };

  const projectionTone =
    projection?.level === 'over' ? 'bad' : projection?.level === 'warn' || projection?.level === 'unset' ? 'warn' : null;

  return (
    <Shell pathname="/budget">
      <Page
        eyebrow="Money"
        title="Budget & spend"
        subtitle="The monthly ceiling, what has been spent so far, and the daily run rate projected to month-end."
        actions={
          <button
            type="button"
            className="btn btn-quiet"
            disabled={budget.loading || trends.loading}
            onClick={() => {
              budget.reload();
              trends.reload();
              people.reload();
            }}
          >
            <RangeStatsBar sections={['spend']} />
            Refresh
          </button>
        }
      >
        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <State
          loading={budget.loading || trends.loading || people.loading}
          error={budget.error || trends.error}
          onRetry={() => {
            budget.reload();
            trends.reload();
            people.reload();
          }}
        >
          {projection?.level === 'over' ? (
            <Notice tone="bad">
              Projection alert: at {money(projection.dailyAverageUsd)}/day, {monthLabel(activeMonth)} is
              projected to finish at {money(projection.projectedUsd)} — {money(projection.overBudgetUsd)}{' '}
              over the {money(budgetUsd)} budget.
            </Notice>
          ) : null}
          {projection?.level === 'warn' ? (
            <Notice tone="warn">
              Projection warning: at {money(projection.dailyAverageUsd)}/day, {monthLabel(activeMonth)} is
              projected to finish at {money(projection.projectedUsd)}, above 80% of the {money(budgetUsd)}{' '}
              budget.
            </Notice>
          ) : null}
          {projection?.level === 'unset' ? (
            <Notice tone="warn">No monthly budget is set yet, so there is no ceiling to project against.</Notice>
          ) : null}

          <div className="grid grid-4 ops-stats">
            <Stat
              label="Monthly budget"
              value={money(budgetUsd)}
              note="Resets on the 1st, IST"
            />
            <Stat
              label="Spent so far"
              value={money(trends.data?.spentUsd ?? budget.data?.spentUsd ?? 0, 4)}
              note={String(trends.data?.total?.calls || 0) + ' model calls this month'}
            />
            <Stat
              label="Remaining"
              value={money(trends.data?.remainingUsd ?? budget.data?.remainingUsd ?? 0, 4)}
              note={
                budgetUsd > 0
                  ? Math.round(Number(trends.data?.usedPct ?? budget.data?.usedPct ?? 0) * 100) + '% of budget used'
                  : 'No budget set'
              }
              tone={
                budgetUsd > 0 && Number(trends.data?.remainingUsd ?? budget.data?.remainingUsd ?? 0) < 0
                  ? 'bad'
                  : undefined
              }
            />
            <Stat
              label="Projected month-end"
              value={money(projection?.projectedUsd ?? 0)}
              note={
                projection
                  ? money(projection.dailyAverageUsd) + '/day · day ' + projection.dayOfMonth + ' of ' + projection.daysInMonth
                  : 'Calculating'
              }
              tone={projectionTone || undefined}
            />
          </div>

          <div className="chart-grid">
            <div className="chart-panel">
              <div className="chart-panel-head">
                <div>
                  <h3>Daily spend trend · {monthLabel(activeMonth)}</h3>
                  <p>Cost per IST day. Hover any point for the amount.</p>
                </div>
                <div className="chart-panel-value">{money(trends.data?.spentUsd ?? budget.data?.spentUsd ?? 0, 4)}</div>
              </div>
              <TrendChart
                points={dayPoints}
                valueKey="value"
                color="#5b5bf5"
                label="Daily spend trend for the selected month"
                formatValue={(value, point) => `${money(value, 4)} · ${point?.calls ?? 0} calls`}
                formatX={(point) => String(point.at || '').slice(8, 10)}
                emptyText="No model spend has been recorded for this month yet"
              />
            </div>

            <div className="chart-panel">
              <div className="chart-panel-head">
                <div>
                  <h3>Failed calls by day</h3>
                  <p>Error days turn red so failures stand out.</p>
                </div>
                <div className="chart-panel-value">{Number(trends.data?.total?.errors ?? 0)}<small>errors</small></div>
              </div>
              <TrendChart
                points={dayPoints}
                valueKey="errors"
                color={(value) => (Number(value || 0) > 0 ? '#e11d48' : '#10b981')}
                label="Failed calls by day"
                formatValue={(value) => `${Math.round(value)} error(s)`}
                formatX={(point) => String(point.at || '').slice(8, 10)}
                emptyText="No model spend has been recorded for this month yet"
              />
            </div>
          </div>

          <div className="split">
            <div>
              <Card
                title="Daily spend"
                subtitle="Spend per IST day this month; bars with failed calls are highlighted in red."
                actions={
                  <input
                    type="month"
                    className="budget-month"
                    aria-label="Trend month"
                    value={month || activeMonth}
                    onChange={(event) => setMonth(event.target.value)}
                  />
                }
              >
                <State loading={trends.loading} error={trends.error} onRetry={trends.reload}>
                  {trends.data?.days?.length ? (
                    <DailyChart days={trends.data.days} projection={trends.data.projection} />
                  ) : (
                    <div className="empty">No model spend has been recorded for {monthLabel(activeMonth)} yet.</div>
                  )}
                </State>
              </Card>

              <Card
                title="Spend by provider"
                subtitle="Which provider carried the calls, how many failed, and how slow they were."
              >
                <State loading={trends.loading} error={trends.error} onRetry={trends.reload}>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Provider</th>
                          <th>Calls</th>
                          <th>Errors</th>
                          <th>Avg latency</th>
                          <th>Spend</th>
                        </tr>
                      </thead>
                      <tbody>
                        {trends.data?.byProvider?.length ? (
                          trends.data.byProvider.map((row) => (
                            <tr key={row.provider}>
                              <td>
                                <strong>{row.provider}</strong>
                              </td>
                              <td>{row.calls}</td>
                              <td>
                                {row.errors ? (
                                  <Badge tone="bad">{row.errors}</Badge>
                                ) : (
                                  <span className="soft">0</span>
                                )}
                              </td>
                              <td className="soft">
                                {row.avgLatencyMs === null || row.avgLatencyMs === undefined
                                  ? '—'
                                  : row.avgLatencyMs + ' ms'}
                              </td>
                              <td>
                                <strong>{money(row.costUsd, 4)}</strong>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={5} className="soft">
                              No provider spend recorded for this month.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </State>
              </Card>
            </div>

            <div>
              <Card
                title="Monthly budget"
                subtitle="Standing limit: saving it updates this month and carries into future months."
              >
                <form onSubmit={saveMonthly}>
                  <Field label="Budget (USD)" hint="Set 0 to remove the ceiling; projection alerts still report spend.">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={monthly}
                      onChange={(event) => setMonthly(event.target.value)}
                      placeholder="0.00"
                    />
                  </Field>
                  <div className="row-actions">
                    <button type="submit" className="btn" disabled={busy === 'monthly'}>
                      {busy === 'monthly' ? 'Saving…' : 'Save budget'}
                    </button>
                  </div>
                </form>

                {projection ? (
                  <div className="kv" style={{ marginTop: 16 }}>
                    <div>
                      <span>Day</span>
                      <strong>
                        {projection.dayOfMonth} of {projection.daysInMonth}
                      </strong>
                    </div>
                    <div>
                      <span>Burn rate</span>
                      <strong>{money(projection.dailyAverageUsd)}/day</strong>
                    </div>
                    <div>
                      <span>Projected</span>
                      <strong>{money(projection.projectedUsd)}</strong>
                    </div>
                    <div>
                      <span>Over budget</span>
                      <strong>{projection.overBudgetUsd > 0 ? money(projection.overBudgetUsd) : '—'}</strong>
                    </div>
                  </div>
                ) : null}
              </Card>
            </div>
          </div>

          <Card
            title="Per-agent caps & spend"
            subtitle="A soft monthly cap per agent. Reaching it does not stop work; it is a signal for the Manager and a ceiling for rebalancing. Leave 0 for no cap."
          >
            <State loading={people.loading || trends.loading} error={people.error || trends.error} onRetry={people.reload}>
              {agentRows.length ? (
                agentRows.map((person) => {
                  const capValue = Number(capDrafts[person.id] ?? 0);
                  const pct = capValue > 0 ? Math.min(1, person.spentUsd / capValue) : 0;
                  const barClass =
                    'cap-bar' +
                    (capValue > 0 && person.spentUsd >= capValue
                      ? ' is-full'
                      : capValue > 0 && person.spentUsd >= capValue * 0.8
                        ? ' is-warn'
                        : '');
                  return (
                    <div className="cap-row" key={person.id}>
                      <div className="cap-top">
                        <span>
                          <strong>{person.name}</strong>{' '}
                          <Badge tone="neutral">{person.role || 'agent'}</Badge>
                          {person.status && person.status !== 'active' ? (
                            <>
                              {' '}
                              <Badge tone="warn">{person.status}</Badge>
                            </>
                          ) : null}
                        </span>
                        <small>
                          {money(person.spentUsd, 4)} spent
                          {person.calls ? ' · ' + person.calls + ' calls' : ''}
                          {person.errors ? ' · ' + person.errors + ' errors' : ''}
                          {capValue > 0
                            ? ' · ' + money(capValue) + ' cap (' + Math.round(pct * 100) + '%)'
                            : ' · no cap'}
                        </small>
                      </div>
                      {capValue > 0 ? (
                        <div className={barClass}>
                          <i style={{ width: Math.round(pct * 100) + '%' }} />
                        </div>
                      ) : null}
                      <div className="budget-cap-edit">
                        <label className="budget-cap-label">
                          <span>Monthly cap (USD)</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={capDrafts[person.id] ?? ''}
                            placeholder="0 = no cap"
                            onChange={(event) =>
                              setCapDrafts((current) => ({ ...current, [person.id]: event.target.value }))
                            }
                          />
                        </label>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={busy === person.id || busy === 'monthly'}
                          onClick={() => saveCap(person)}
                        >
                          {busy === person.id ? 'Saving…' : 'Save cap'}
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="empty">No agents to cap yet.</div>
              )}
            </State>
          </Card>
        </State>
      </Page>
    </Shell>
  );
}
