'use client';

import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Notice, Page, State, money, relativeTime, useApi } from '@/components/Ui';
import { MetricRing } from '@/components/Charts';
import CharterEditor from '@/components/CharterEditor';
import { company } from '@/lib/api';

export default function SettingsPage() {
  const settings = useApi(() => company.settings(), []);
  const budget = useApi(() => company.budget(), []);
  const health = useApi(() => company.edulariHealth(), []);
  const capacity = useApi(() => company.capacity(), []);

  const [brief, setBrief] = useState('');
  const [name, setName] = useState('');
  const [monthly, setMonthly] = useState('');
  const [autoPublish, setAutoPublish] = useState('1');
  const [autoPublishBlogs, setAutoPublishBlogs] = useState('1');
  const [autonomy, setAutonomy] = useState('full');
  const [minSeo, setMinSeo] = useState('75');
  const [researchQuota, setResearchQuota] = useState('4');
  const [maxHires, setMaxHires] = useState('2');
  const [allowance, setAllowance] = useState('0');
  const [dueHours, setDueHours] = useState('72');
  const [rebalance, setRebalance] = useState('1');
  const [emergencyStop, setEmergencyStop] = useState(false);
  const [stopBusy, setStopBusy] = useState(false);
  const [stopMessage, setStopMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (!settings.data) return;
    setBrief(settings.data.settings.company_brief || '');
    setName(settings.data.settings.company_name || 'Edulari');
    setAutoPublish(settings.data.settings.auto_publish || '1');
    setAutoPublishBlogs(settings.data.settings.auto_publish_blogs === '0' ? '0' : '1');
    setAutonomy(settings.data.settings.autonomy_level || 'full');
    setMinSeo(String(settings.data.settings.min_seo_score ?? '75'));
    setResearchQuota(String(settings.data.settings.research_daily_quota ?? '4'));
    setMaxHires(String(settings.data.settings.max_hires_per_month ?? '2'));
    setAllowance(String(settings.data.settings.agent_token_allowance ?? '0'));
    setDueHours(String(settings.data.settings.task_due_hours ?? '72'));
    setRebalance(settings.data.settings.manager_rebalance ?? '1');
    setEmergencyStop(settings.data.settings.emergency_stop === '1');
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
        auto_publish_blogs: autoPublishBlogs,
        autonomy_level: autonomy,
        min_seo_score: Math.round(Number(minSeo) || 75),
        research_daily_quota: Math.round(Number(researchQuota) || 4),
        max_hires_per_month: Math.round(Number(maxHires) || 2),
        budgetUsd: monthly,
        agent_token_allowance: Math.max(0, Math.round(Number(allowance) || 0)),
        task_due_hours: Math.round(Number(dueHours) || 72),
        manager_rebalance: rebalance,
      });
      await Promise.all([settings.reload(), budget.reload()]);
      setMessage('Saved. The CEO and Manager read these rules on the next cycle.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  // Emergency stop is its own switch: a single confirm, applied immediately.
  const toggleEmergencyStop = async () => {
    const next = !emergencyStop;
    const ok = window.confirm(
      next
        ? 'Emergency stop: halt every agent and the hourly cycle right now?'
        : 'Lift the emergency stop and let the company resume on its next cycle?',
    );
    if (!ok) return;
    setStopBusy(true);
    setStopMessage(null);
    try {
      const result = await company.saveSettings({ emergency_stop: next ? '1' : '0' });
      setEmergencyStop(result?.emergency_stop === '1');
      setStopMessage(next ? 'Emergency stop is ON. Cycles are skipped until you lift it.' : 'Emergency stop lifted.');
      await settings.reload();
    } catch (error) {
      setStopMessage(error.message);
    } finally {
      setStopBusy(false);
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
                  title="Emergency stop"
                  subtitle="One switch for the whole company. While it is on, every agent pauses and the hourly cycle is skipped."
                  className={emergencyStop ? 'emergency-card is-on' : 'emergency-card'}
                >
                  <div className="emergency-row">
                    <div>
                      <strong>{emergencyStop ? 'Company is stopped' : 'Company is running'}</strong>
                      <p className="soft" style={{ fontSize: 12.5, marginTop: 4 }}>
                        {emergencyStop
                          ? 'Nothing ships and no model is called until you lift the stop.'
                          : 'Flip this and confirm to halt all work immediately.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={emergencyStop ? 'btn' : 'btn btn-danger'}
                      onClick={toggleEmergencyStop}
                      disabled={stopBusy}
                    >
                      {stopBusy ? 'Updating…' : emergencyStop ? 'Lift emergency stop' : 'Emergency stop'}
                    </button>
                  </div>
                  <Notice tone={emergencyStop ? 'bad' : undefined}>{stopMessage}</Notice>
                </Card>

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
                    <Field
                      label="Auto-publish blogs"
                      hint="Blogs still pass the editorial firewall (approved research + Manager sign-off + SEO audit). Off holds them for the owner."
                    >
                      <select value={autoPublishBlogs} onChange={(e) => setAutoPublishBlogs(e.target.value)}>
                        <option value="1">On — publish researched, SEO-approved blogs</option>
                        <option value="0">Off — hold every blog for the owner</option>
                      </select>
                    </Field>
                    <Field
                      label="Autonomy level"
                      hint="Full: CEO/Manager hire within the limit, create/move teams and approve research. Approval: proposals wait for the owner."
                    >
                      <select value={autonomy} onChange={(e) => setAutonomy(e.target.value)}>
                        <option value="full">Full — run the company within budget</option>
                        <option value="approval">Owner approval for org changes</option>
                      </select>
                    </Field>
                    <Field label="Minimum SEO score" hint="Editorial gate blocks blogs below this audit score (0-100).">
                      <input
                        value={minSeo}
                        onChange={(e) => setMinSeo(e.target.value)}
                        inputMode="numeric"
                        placeholder="75"
                      />
                    </Field>
                    <Field label="Research approvals / cycle" hint="Most pending research briefs the Manager may approve in one cycle.">
                      <input
                        value={researchQuota}
                        onChange={(e) => setResearchQuota(e.target.value)}
                        inputMode="numeric"
                        placeholder="4"
                      />
                    </Field>
                    <Field label="Hires per month" hint="Hard cap on new agents/team leads created autonomously per month.">
                      <input
                        value={maxHires}
                        onChange={(e) => setMaxHires(e.target.value)}
                        inputMode="numeric"
                        placeholder="2"
                      />
                    </Field>
                    <Field
                      label="Agent tokens / day"
                      hint="Fixed allowance per agent, floored at 1,000,000. 0 derives it from provider capacity ÷ roster."
                    >
                      <input
                        value={allowance}
                        onChange={(e) => setAllowance(e.target.value)}
                        inputMode="numeric"
                        placeholder="0"
                      />
                    </Field>
                    <Field label="Task window (hours)" hint="Soft due window used for lateness signals, not a cutoff.">
                      <input
                        value={dueHours}
                        onChange={(e) => setDueHours(e.target.value)}
                        inputMode="numeric"
                        placeholder="72"
                      />
                    </Field>
                    <Field label="Manager rebalancing" hint="On: Manager may move unlocked agents to balance capacity.">
                      <select value={rebalance} onChange={(e) => setRebalance(e.target.value)}>
                        <option value="1">On</option>
                        <option value="0">Off</option>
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
                <Card title="Today's tokens" subtitle="Resets at IST midnight. Counts prompt + completion.">
                  {capacity.data ? (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}>
                        <MetricRing
                          value={capacity.data.unlimited ? 0 : capacity.data.totalUsed}
                          max={capacity.data.unlimited ? 1 : Math.max(1, capacity.data.totalCapacity || 1)}
                          label="Today's token usage"
                          color={
                            capacity.data.unlimited
                              ? '#5b5bf5'
                              : capacity.data.totalUsed >= capacity.data.totalCapacity
                                ? '#e11d48'
                                : capacity.data.totalUsed / Math.max(1, capacity.data.totalCapacity) >= 0.8
                                  ? '#f59e0b'
                                  : '#10b981'
                          }
                        />
                      </div>
                      {!capacity.data.unlimited ? (
                        <div className={`bar${capacity.data.totalUsed >= capacity.data.totalCapacity ? ' is-warn' : ''}`}>
                          <i
                            style={{
                              width: `${Math.min(
                                100,
                                Math.round((capacity.data.totalUsed / Math.max(1, capacity.data.totalCapacity)) * 100),
                              )}%`,
                            }}
                          />
                        </div>
                      ) : null}
                      <div className="kv" style={{ marginTop: 14 }}>
                        <div>
                          <span>Used</span>
                          <strong>{(capacity.data.totalUsed || 0).toLocaleString()}</strong>
                        </div>
                        <div>
                          <span>Capacity</span>
                          <strong>
                            {capacity.data.unlimited ? 'Unlimited' : (capacity.data.totalCapacity || 0).toLocaleString()}
                          </strong>
                        </div>
                        <div>
                          <span>Per-agent share</span>
                          <strong>{(capacity.data.defaultAllowance || 0).toLocaleString()}</strong>
                        </div>
                      </div>
                      <p className="soft" style={{ fontSize: 12, marginTop: 10 }}>
                        Keys at their daily limit are skipped and work rotates to the next provider. Agents with no
                        headroom pause until midnight; nearly finished tasks may borrow spare tokens from idle agents.
                        {capacity.data.estimated
                          ? ' ≈ Some counts today are estimated (~4 characters per token) because the provider omitted usage.'
                          : ''}
                      </p>
                    </>
                  ) : (
                    <p className="soft">Loading…</p>
                  )}
                </Card>

                <Card title="This month" subtitle={`Resets 1st of next month (IST)`}>
                  {budget.data ? (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}>
                        <MetricRing
                          value={Math.round(Number(budget.data.usedPct || 0) * 100)}
                          max={100}
                          label="Monthly budget used"
                          color={budget.data.usedPct >= 0.9 ? '#e11d48' : budget.data.usedPct >= 0.75 ? '#f59e0b' : '#10b981'}
                        />
                      </div>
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
