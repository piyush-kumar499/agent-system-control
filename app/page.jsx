'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import DirectiveBox from '@/components/DirectiveBox';
import { Badge, Card, Page, Stat, State, StatusBadge, money, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

export default function DashboardPage() {
  const { data, error, loading, reload } = useApi(() => company.dashboard(), []);
  const [busy, setBusy] = useState(false);

  const runNow = async () => {
    setBusy(true);
    try {
      await company.runCycle();
      await reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell pathname="/">
      <Page
        eyebrow="Company"
        title="Today at Edulari"
        subtitle="One dashboard for the whole company: what shipped, what is waiting on you, and what it cost."
        actions={
          <button type="button" className="btn" onClick={runNow} disabled={busy}>
            {busy ? 'Running cycle…' : 'Run a cycle now'}
          </button>
        }
      >
        <State loading={loading} error={error} onRetry={reload}>
          {data ? (
            <>
              <div className="grid grid-4">
                <Stat label="Published" value={data.counts.published} note="all time" tone="good" />
                <Stat label="In the pipeline" value={data.counts.review} note="assigned, drafting or in review" />
                <Stat
                  label="Waiting on you"
                  value={data.counts.pendingApprovals}
                  note="approvals to decide"
                  tone={data.counts.pendingApprovals ? 'warn' : undefined}
                />
                <Stat
                  label={`Spend · ${data.budget.month}`}
                  value={money(data.budget.spentUsd, 3)}
                  note={`of ${money(data.budget.budgetUsd)} budget`}
                />
              </div>

              <DirectiveBox />

              <Card
                title="Monthly budget"
                subtitle={`Resets on the 1st (IST). ${
                  data.budget.budgetUsd > 0
                    ? `${Math.round(data.budget.usedPct * 100)}% used`
                    : 'No budget set yet'
                }`}
              >
                <div className={`bar${data.budget.usedPct >= 0.9 ? ' is-warn' : ''}`}>
                  <i style={{ width: `${Math.min(100, Math.round(data.budget.usedPct * 100))}%` }} />
                </div>
                <p className="soft" style={{ fontSize: 12.5, marginTop: 10 }}>
                  {money(data.budget.spentUsd, 4)} spent · {money(data.budget.remainingUsd, 2)} left ·{' '}
                  {money(data.budget.allocatedUsd, 2)} allocated to agents. Caps are a signal, not a stop — agents keep
                  working and the CEO reports the overspend.
                </p>
              </Card>

              <Card
                title="Research & editorial pipeline"
                subtitle="Approved research becomes SEO-checked blogs. Nothing bypasses the firewall."
                actions={
                  <>
                    <a className="btn btn-quiet btn-sm" href="/research">
                      Research team
                    </a>
                    <a className="btn btn-quiet btn-sm" href="/editorial">
                      Editorial board
                    </a>
                  </>
                }
              >
                <div className="ops-policy">
                  <div>
                    <span>Research pending</span>
                    <strong>{data.counts.researchPending ?? 0}</strong>
                  </div>
                  <div>
                    <span>Research approved</span>
                    <strong>{data.counts.researchApproved ?? 0}</strong>
                  </div>
                  <div>
                    <span>Researched blogs published</span>
                    <strong>{data.counts.researchPublished ?? 0}</strong>
                  </div>
                  <div>
                    <span>Held by SEO gate</span>
                    <strong>{data.counts.heldBlogs ?? 0}</strong>
                  </div>
                  <div>
                    <span>Live on Edulari</span>
                    <strong>
                      <a href="/blogs">{data.counts.liveBlogs ?? 0}</a>
                    </strong>
                  </div>
                  <div>
                    <span>Removed posts</span>
                    <strong>{data.counts.removedBlogs ?? 0}</strong>
                  </div>
                </div>
              </Card>

              <div className="split">
                <Card
                  title="Latest published"
                  subtitle="Work that went live on the Edulari site"
                  actions={
                    <a className="btn btn-quiet btn-sm" href="/activity">
                      All activity
                    </a>
                  }
                >
                  {data.latestPublished.length ? (
                    <ul className="listing">
                      {data.latestPublished.map((item) => (
                        <li key={item.id}>
                          <span className="listing-main">
                            <strong>{item.title}</strong>
                            <small>{relativeTime(item.updated_at)}</small>
                          </span>
                          <Badge>{item.type}</Badge>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="empty">
                      Nothing published yet. The first cycle drafts and ships work automatically.
                    </div>
                  )}
                </Card>

                <Card
                  title="Waiting for your decision"
                  actions={
                    <a className="btn btn-quiet btn-sm" href="/owner">
                      Open approvals
                    </a>
                  }
                >
                  {data.latestApprovals.length ? (
                    <ul className="listing">
                      {data.latestApprovals.map((item) => (
                        <li key={item.id}>
                          <span className="listing-main">
                            <strong>{item.title}</strong>
                            <small>
                              {item.requestedRole || 'company'} · {relativeTime(item.createdAt)}
                            </small>
                          </span>
                          <StatusBadge status={item.status} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="empty">Nothing waiting. The company is running on its own.</div>
                  )}
                </Card>
              </div>

              <div className="split">
                <Card title="Recent activity" subtitle="Straight from the agents and the company loop">
                  {data.activity.length ? (
                    <ul className="timeline">
                      {data.activity.slice(0, 10).map((item) => (
                        <li key={item.id}>
                          <time>{relativeTime(item.createdAt)}</time>
                          <span>
                            <span className={`level level-${item.level}`}>{item.level}</span>
                            {item.message}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="empty">No activity logged yet.</div>
                  )}
                </Card>

                <Card title="Company cycles" subtitle="Each cycle runs the CEO → Manager → teams loop">
                  {data.latestRuns.length ? (
                    <ul className="listing">
                      {data.latestRuns.map((run) => (
                        <li key={run.id}>
                          <span className="listing-main">
                            <strong>{run.summary || run.kind}</strong>
                            <small>{relativeTime(run.createdAt)}</small>
                          </span>
                          <StatusBadge status={run.status} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="empty">No cycles logged yet.</div>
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
