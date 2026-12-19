'use client';

import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Notice, Page, State, money, relativeTime, useApi } from '@/components/Ui';
import CharterEditor from '@/components/CharterEditor';
import { company } from '@/lib/api';

export default function SettingsPage() {
  const settings = useApi(() => company.settings(), []);
  const budget = useApi(() => company.budget(), []);
  const health = useApi(() => company.edulariHealth(), []);

  const [brief, setBrief] = useState('');
  const [name, setName] = useState('');
  const [monthly, setMonthly] = useState('');
  const [autoPublish, setAutoPublish] = useState('1');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (!settings.data) return;
    setBrief(settings.data.settings.company_brief || '');
    setName(settings.data.settings.company_name || 'Edulari');
    setAutoPublish(settings.data.settings.auto_publish || '1');
    // The month row is authoritative; settings is only the fallback figure.
    const monthBudget = Number(budget.data?.budgetUsd || 0);
    const standing = Number(settings.data.settings.monthly_budget_usd || 0);
    setMonthly(String(monthBudget > 0 ? monthBudget : standing || ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.data, budget.data]);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await company.saveSettings({
        company_brief: brief,
        company_name: name,
        auto_publish: autoPublish,
        budgetUsd: monthly,
      });
      await Promise.all([settings.reload(), budget.reload()]);
      setMessage('Saved. The CEO reads the brief on its next cycle.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell pathname="/settings">
      <Page
        eyebrow="Setup"
        title="Settings"
        subtitle="The company brief is the single source of truth: the CEO reads it before every direction it gives."
        actions={
          <button type="button" className="btn" onClick={save} disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        }
      >
        <State loading={settings.loading} error={settings.error} onRetry={settings.reload}>
          {settings.data ? (
            <div className="split">
              <div>
                <Card
                  title="Company brief"
                  subtitle="Mission, audience, what we sell, and the goal for the month. Written in your words."
                >
                  <Field
                    label="Brief"
                    hint="The CEO re-reads this every hour. Keep it specific about audience and what counts as a good month."
                  >
                    <textarea
                      rows={10}
                      value={brief}
                      onChange={(e) => setBrief(e.target.value)}
                      placeholder="Edulari sells…"
                    />
                  </Field>
                  <div className="form-grid">
                    <Field label="Company name">
                      <input value={name} onChange={(e) => setName(e.target.value)} />
                    </Field>
                    <Field label="Monthly budget (USD)" hint="Resets on the 1st of the month, IST.">
                      <input value={monthly} onChange={(e) => setMonthly(e.target.value)} inputMode="decimal" />
                    </Field>
                    <Field label="Auto-publish" hint="On: reviewed work publishes itself. Off: it waits for you.">
                      <select value={autoPublish} onChange={(e) => setAutoPublish(e.target.value)}>
                        <option value="1">On — publish after review</option>
                        <option value="0">Off — hold every draft for me</option>
                      </select>
                    </Field>
                  </div>
                  <Notice>{message}</Notice>
                </Card>

                <CharterEditor />

                <Card title="Publishing target" subtitle="Where approved work lands.">
                  <div className="kv">
                    <div>
                      <span>Mode</span>
                      <strong>
                        {health.data?.mode === 'live' ? 'Live Edulari' : health.data?.mode === 'mock' ? 'Simulator' : '—'}
                      </strong>
                    </div>
                    <div>
                      <span>Reachable</span>
                      <strong>{health.data?.ok ? 'Yes' : health.data?.error ? 'No' : 'Checking…'}</strong>
                    </div>
                    <div>
                      <span>Courses visible</span>
                      <strong>{health.data?.courses ?? '—'}</strong>
                    </div>
                  </div>
                  {health.data?.error ? <p className="error" style={{ fontSize: 12.5 }}>{health.data.error}</p> : null}
                  <p className="soft" style={{ fontSize: 12.5, marginTop: 12 }}>
                    Blogs are published directly to the site. Courses are created, filled with sections and lessons, then
                    published. SEO output is a blog post carrying full meta fields — no separate endpoint.
                  </p>
                </Card>
              </div>

              <div>
                <Card title="This month" subtitle={`Resets 1st of next month (IST)`}>
                  {budget.data ? (
                    <>
                      <div className={`bar${budget.data.usedPct >= 0.9 ? ' is-warn' : ''}`}>
                        <i style={{ width: `${Math.min(100, Math.round(budget.data.usedPct * 100))}%` }} />
                      </div>
                      <div className="kv" style={{ marginTop: 14 }}>
                        <div>
                          <span>Budget</span>
                          <strong>{money(budget.data.budgetUsd)}</strong>
                        </div>
                        <div>
                          <span>Spent</span>
                          <strong>{money(budget.data.spentUsd, 4)}</strong>
                        </div>
                        <div>
                          <span>Remaining</span>
                          <strong>{money(budget.data.remainingUsd)}</strong>
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="soft">Loading…</p>
                  )}
                </Card>

                <Card title="Your account" subtitle="Owner access. More accounts can be added later.">
                  <ul className="listing">
                    <li>
                      <span className="listing-main">
                        <strong>Email</strong>
                        <small>piyushchaurasiya805@gmail.com</small>
                      </span>
                      <Badge tone="good">Owner</Badge>
                    </li>
                    <li>
                      <span className="listing-main">
                        <strong>Password</strong>
                        <small>Read from the server’s CONTROL_PASSWORD environment variable.</small>
                      </span>
                      <Badge tone="neutral">Env</Badge>
                    </li>
                  </ul>
                </Card>

                <Card title="Company clock" subtitle="CEO ↔ Manager runs hourly, plus on any decision.">
                  <ul className="listing">
                    <li>
                      <span className="listing-main">
                        <strong>Hourly direction</strong>
                        <small>The CEO writes, the Manager allocates.</small>
                      </span>
                      <Badge tone="good">On</Badge>
                    </li>
                    <li>
                      <span className="listing-main">
                        <strong>Instant on decision</strong>
                        <small>Approving a proposal re-runs the loop immediately.</small>
                      </span>
                      <Badge tone="good">On</Badge>
                    </li>
                    <li>
                      <span className="listing-main">
                        <strong>Budget caps</strong>
                        <small>Soft signal — agents keep working and overspend is reported.</small>
                      </span>
                      <Badge tone="warn">Soft</Badge>
                    </li>
                  </ul>
                </Card>
              </div>
            </div>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
