'use client';

import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Notice, Page, State, Stat, money, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Alerts & rules engine.
 *
 * Rules watch company metrics (daily spend, monthly projection, stuck agents,
 * failed calls, model failures, open escalations). When a threshold is
 * crossed an in-app alert is raised and, if configured, a webhook receives
 * the payload. Webhook URLs are stored server-side and only returned masked.
 */

const TABS = [
  { key: 'active', label: 'Active' },
  { key: 'open', label: 'Open' },
  { key: 'acknowledged', label: 'Acknowledged' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'all', label: 'All' },
];

const SEVERITIES = ['info', 'warning', 'critical'];
const SEVERITY_TONE = { info: 'neutral', warning: 'warn', critical: 'bad' };
const ALERT_STATUS_TONE = { open: 'warn', acknowledged: 'neutral', resolved: 'good' };

function formatValue(kind, value, kinds) {
  if (value === null || value === undefined) return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  const entry = kinds.find((item) => item.key === kind);
  if (entry?.unit === 'usd') return money(n);
  if (entry?.unit === 'pct') return n.toFixed(1) + '%';
  return String(n);
}

const EMPTY_FORM = {
  name: '',
  kind: '',
  threshold: '',
  severity: 'warning',
  windowMinutes: '60',
  cooldownMinutes: '60',
  webhookUrl: '',
  enabled: true,
};

export default function AlertsPage() {
  const alerts = useApi(() => company.alerts(), []);
  const reload = alerts.reload;
  const [tab, setTab] = useState('active');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [edits, setEdits] = useState({});
  const [webhookInput, setWebhookInput] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) reload();
    }, 30_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const data = alerts.data;
  const kinds = data?.kinds || [];
  const rules = data?.rules || [];
  const items = data?.items || [];
  const summary = data?.summary || {};
  const settings = data?.settings?.webhook || { configured: false };
  const kindByKey = Object.fromEntries(kinds.map((entry) => [entry.key, entry]));
  const selectedKind = kindByKey[form.kind] || null;

  useEffect(() => {
    if (!form.kind && kinds.length) {
      const first = kinds[0];
      setForm((current) => ({
        ...current,
        kind: first.key,
        threshold: String(first.defaultThreshold),
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kinds.length]);

  const flash = (message) => {
    setNotice(message);
    setError('');
  };
  const fail = (err, fallback) => {
    setError(err?.message || fallback);
    setNotice('');
  };

  const filtered = items.filter((item) => {
    if (tab === 'all') return true;
    if (tab === 'active') return item.status === 'open' || item.status === 'acknowledged';
    return item.status === tab;
  });

  const evaluateNow = async () => {
    setBusy('evaluate');
    try {
      const result = await company.evaluateAlerts();
      flash(
        `Evaluated ${result.evaluated} rule(s): ${result.triggered} raised, ${result.updated} refreshed.`,
      );
      await reload();
    } catch (err) {
      fail(err, 'Could not evaluate the rules.');
    } finally {
      setBusy('');
    }
  };

  const triage = async (alert, action) => {
    setBusy(alert.id + ':' + action);
    try {
      if (action === 'ack') await company.ackAlert(alert.id);
      else await company.resolveAlert(alert.id);
      flash(action === 'ack' ? 'Alert acknowledged.' : 'Alert resolved.');
      await reload();
    } catch (err) {
      fail(err, 'Could not update the alert.');
    } finally {
      setBusy('');
    }
  };

  const changeKind = (kind) => {
    const entry = kindByKey[kind];
    setForm((current) => ({
      ...current,
      kind,
      threshold: entry ? String(entry.defaultThreshold) : current.threshold,
    }));
  };

  const createRule = async (event) => {
    event.preventDefault();
    const threshold = Number(form.threshold);
    const cooldownMinutes = Number(form.cooldownMinutes || 0);
    const windowMinutes = Number(form.windowMinutes || 60);
    if (!form.name.trim()) {
      fail(null, 'Give the rule a name.');
      return;
    }
    if (form.threshold === '' || !Number.isFinite(threshold)) {
      fail(null, 'Threshold must be a number.');
      return;
    }
    setBusy('create');
    try {
      await company.createAlertRule({
        name: form.name.trim(),
        kind: form.kind,
        threshold,
        severity: form.severity,
        cooldownMinutes: Number.isFinite(cooldownMinutes) ? cooldownMinutes : 0,
        ...(selectedKind?.windowed ? { windowMinutes: Number.isFinite(windowMinutes) ? windowMinutes : 60 } : {}),
        ...(form.webhookUrl.trim() ? { webhookUrl: form.webhookUrl.trim() } : {}),
        enabled: form.enabled,
      });
      flash('Rule created. It is evaluated on the next schedule or when you click Evaluate now.');
      const entry = kindByKey[form.kind];
      setForm({
        ...EMPTY_FORM,
        kind: entry?.key || '',
        threshold: entry ? String(entry.defaultThreshold) : '',
      });
      await reload();
    } catch (err) {
      fail(err, 'Could not create the rule.');
    } finally {
      setBusy('');
    }
  };

  const editFor = (rule) => {
    const current = edits[rule.id] || {};
    return {
      threshold: current.threshold ?? String(rule.threshold),
      cooldownMinutes: current.cooldownMinutes ?? String(rule.cooldownMinutes),
      windowMinutes: current.windowMinutes ?? String(rule.windowMinutes),
    };
  };

  const changeEdit = (rule, field, value) => {
    setEdits((current) => ({
      ...current,
      [rule.id]: { ...editFor(rule), ...(current[rule.id] || {}), [field]: value },
    }));
  };

  const saveRule = async (rule) => {
    const draft = editFor(rule);
    const threshold = Number(draft.threshold);
    const cooldownMinutes = Number(draft.cooldownMinutes);
    const windowMinutes = Number(draft.windowMinutes);
    if (draft.threshold === '' || !Number.isFinite(threshold)) {
      fail(null, 'Threshold must be a number.');
      return;
    }
    if (!Number.isFinite(cooldownMinutes) || cooldownMinutes < 0) {
      fail(null, 'Cooldown must be zero or more minutes.');
      return;
    }
    const kind = kindByKey[rule.kind];
    setBusy(rule.id + ':save');
    try {
      await company.updateAlertRule(rule.id, {
        threshold,
        cooldownMinutes,
        ...(kind?.windowed ? { windowMinutes } : {}),
      });
      flash(`Saved "${rule.name}".`);
      setEdits((current) => {
        const next = { ...current };
        delete next[rule.id];
        return next;
      });
      await reload();
    } catch (err) {
      fail(err, 'Could not save the rule.');
    } finally {
      setBusy('');
    }
  };

  const toggleRule = async (rule) => {
    setBusy(rule.id + ':toggle');
    try {
      await company.updateAlertRule(rule.id, { enabled: !rule.enabled });
      flash(`"${rule.name}" ${rule.enabled ? 'paused' : 'enabled'}.`);
      await reload();
    } catch (err) {
      fail(err, 'Could not update the rule.');
    } finally {
      setBusy('');
    }
  };

  const removeRule = async (rule) => {
    if (confirmDelete !== rule.id) {
      setConfirmDelete(rule.id);
      return;
    }
    setBusy(rule.id + ':delete');
    try {
      await company.deleteAlertRule(rule.id);
      setConfirmDelete('');
      flash(`Deleted "${rule.name}". Existing alerts stay in the list.`);
      await reload();
    } catch (err) {
      fail(err, 'Could not delete the rule.');
    } finally {
      setBusy('');
    }
  };

  const saveWebhook = async (event) => {
    event.preventDefault();
    setBusy('webhook');
    try {
      await company.saveAlertSettings({ webhookUrl: webhookInput.trim() });
      setWebhookInput('');
      flash(
        webhookInput.trim()
          ? 'Company webhook saved. Rules without their own webhook now deliver here.'
          : 'Company webhook cleared. Rules without their own webhook stay in-app only.',
      );
      await reload();
    } catch (err) {
      fail(err, 'Could not save the webhook.');
    } finally {
      setBusy('');
    }
  };

  return (
    <Shell pathname="/alerts">
      <Page
        eyebrow="Setup"
        title="Alerts & rules engine"
        subtitle="Threshold rules over spend, projections, stuck agents, failed calls and open escalations. Each one raises an in-app alert and can deliver a JSON webhook."
        actions={
          <>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => reload()}
              disabled={alerts.loading}
            >
              <RangeStatsBar sections={['alerts']} />
              Refresh
            </button>
            <button
              type="button"
              className="btn"
              onClick={evaluateNow}
              disabled={busy === 'evaluate'}
            >
              {busy === 'evaluate' ? 'Evaluating…' : 'Evaluate now'}
            </button>
          </>
        }
      >
        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <div className="grid grid-4 ops-stats">
          <Stat
            label="Open"
            value={String(summary.open ?? 0)}
            note="Not yet acknowledged"
            tone={Number(summary.open || 0) > 0 ? 'warn' : 'good'}
          />
          <Stat
            label="Acknowledged"
            value={String(summary.acknowledged ?? 0)}
            note="Seen, still active"
          />
          <Stat label="Resolved" value={String(summary.resolved ?? 0)} note="Closed alerts" tone="good" />
          <Stat
            label="Rules"
            value={String(rules.length)}
            note={rules.length ? `${rules.filter((rule) => rule.enabled).length} enabled` : 'No rules yet'}
          />
        </div>

        <Card
          title="Alert inbox"
          subtitle="Raised by the rules engine. Acknowledge or resolve to mark them handled; an active alert is refreshed in place instead of duplicated."
        >
          <div className="tabs alerts-tabs">
            {TABS.map((entry) => (
              <button
                key={entry.key}
                type="button"
                className={'tab' + (tab === entry.key ? ' is-active' : '')}
                onClick={() => setTab(entry.key)}
              >
                {entry.label}
              </button>
            ))}
          </div>

          <State loading={alerts.loading && !data} error={alerts.error} onRetry={reload}>
            {filtered.length ? (
              <div className="alerts-list">
                {filtered.map((alert) => {
                  const webhook = alert.webhook || {};
                  const ackBusy = busy === alert.id + ':ack';
                  const resolveBusy = busy === alert.id + ':resolve';
                  return (
                    <article key={alert.id} className={'alerts-item alerts-item--' + alert.status}>
                      <div className="alerts-item-head">
                        <div className="alerts-item-title">
                          <Badge tone={SEVERITY_TONE[alert.severity] || 'neutral'}>{alert.severity}</Badge>
                          <Badge tone={ALERT_STATUS_TONE[alert.status] || 'neutral'}>{alert.status}</Badge>
                          <strong>{alert.title}</strong>
                        </div>
                        <span className="soft alerts-time">Raised {relativeTime(alert.createdAt)}</span>
                      </div>

                      {alert.body ? <p className="alerts-body">{alert.body}</p> : null}

                      <div className="alerts-meta">
                        {alert.ruleName ? <span>Rule: {alert.ruleName}</span> : null}
                        {alert.value !== null ? (
                          <span>
                            Measured <strong>{formatValue(alert.kind, alert.value, kinds)}</strong>
                            {alert.threshold !== null ? (
                              <>
                                {' '}
                                vs threshold {formatValue(alert.kind, alert.threshold, kinds)}
                              </>
                            ) : null}
                          </span>
                        ) : null}
                        {webhook.status ? (
                          <span>
                            Webhook:{' '}
                            <Badge tone={webhook.status === 'sent' ? 'good' : 'bad'}>
                              {webhook.status}
                              {webhook.httpStatus ? ` ${webhook.httpStatus}` : ''}
                            </Badge>
                            {webhook.error ? <em className="alerts-hook-error"> {webhook.error}</em> : null}
                          </span>
                        ) : (
                          <span className="soft">No webhook delivered</span>
                        )}
                        {alert.acknowledgedAt ? (
                          <span className="soft">Acknowledged {relativeTime(alert.acknowledgedAt)}</span>
                        ) : null}
                        {alert.resolvedAt ? (
                          <span className="soft">Resolved {relativeTime(alert.resolvedAt)}</span>
                        ) : null}
                      </div>

                      {alert.status === 'open' || alert.status === 'acknowledged' ? (
                        <div className="alerts-actions">
                          {alert.status === 'open' ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => triage(alert, 'ack')}
                              disabled={ackBusy || resolveBusy}
                            >
                              {ackBusy ? 'Saving…' : 'Acknowledge'}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => triage(alert, 'resolve')}
                            disabled={ackBusy || resolveBusy}
                          >
                            {resolveBusy ? 'Saving…' : 'Resolve'}
                          </button>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty">
                {tab === 'active'
                  ? 'No active alerts. Rules are evaluated in the background every minute; use Evaluate now to check immediately.'
                  : 'No alerts in this view.'}
              </div>
            )}
          </State>
        </Card>

        <div className="alerts-layout">
          <Card
            title="New rule"
            subtitle="Pick a metric, a threshold and how loudly it should shout. A rule can override the company webhook with its own URL."
          >
            <form className="alerts-form" onSubmit={createRule}>
              <label className="field">
                <span>Name</span>
                <input
                  type="text"
                  value={form.name}
                  maxLength={120}
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                  placeholder="e.g. Daily spend guardrail"
                />
              </label>

              <label className="field">
                <span>Metric</span>
                <select value={form.kind} onChange={(event) => changeKind(event.target.value)}>
                  {kinds.map((entry) => (
                    <option key={entry.key} value={entry.key}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                {selectedKind ? <small>{selectedKind.description}</small> : null}
              </label>

              <div className="alerts-form-row">
                <label className="field">
                  <span>{selectedKind?.thresholdLabel || 'Threshold'}</span>
                  <input
                    type="number"
                    step="any"
                    value={form.threshold}
                    onChange={(event) => setForm((current) => ({ ...current, threshold: event.target.value }))}
                  />
                </label>
                <label className="field">
                  <span>Severity</span>
                  <select
                    value={form.severity}
                    onChange={(event) => setForm((current) => ({ ...current, severity: event.target.value }))}
                  >
                    {SEVERITIES.map((severity) => (
                      <option key={severity} value={severity}>
                        {severity}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="alerts-form-row">
                {selectedKind?.windowed ? (
                  <label className="field">
                    <span>Window (minutes)</span>
                    <input
                      type="number"
                      min="1"
                      max="10080"
                      value={form.windowMinutes}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, windowMinutes: event.target.value }))
                      }
                    />
                  </label>
                ) : null}
                <label className="field">
                  <span>Cooldown (minutes)</span>
                  <input
                    type="number"
                    min="0"
                    max="10080"
                    value={form.cooldownMinutes}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, cooldownMinutes: event.target.value }))
                    }
                  />
                  <small>Minimum wait before a resolved alert can raise again.</small>
                </label>
              </div>

              <label className="field">
                <span>Rule webhook URL (optional)</span>
                <input
                  type="url"
                  value={form.webhookUrl}
                  onChange={(event) => setForm((current) => ({ ...current, webhookUrl: event.target.value }))}
                  placeholder="https://hooks.example.com/edulari"
                  autoComplete="off"
                  spellCheck={false}
                />
                <small>Overrides the company webhook for this rule. Stored server-side and only ever shown masked.</small>
              </label>

              <label className="alerts-check">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(event) => setForm((current) => ({ ...current, enabled: event.target.checked }))}
                />
                <span>Enabled immediately</span>
              </label>

              <div className="alerts-form-actions">
                <button type="submit" className="btn" disabled={busy === 'create' || !kinds.length}>
                  {busy === 'create' ? 'Creating…' : 'Create rule'}
                </button>
              </div>
            </form>
          </Card>

          <div className="alerts-side">
            <Card
              title="Company webhook"
              subtitle="Default destination for every rule without its own URL. Delivery is best-effort with a 5s timeout and the outcome is stored on each alert."
            >
              <form className="alerts-form" onSubmit={saveWebhook}>
                <div className="alerts-hook-state">
                  {settings.configured ? (
                    <>
                      <Badge tone="good">Configured</Badge>
                      <span className="soft">{settings.host || 'Custom endpoint'}</span>
                    </>
                  ) : (
                    <>
                      <Badge tone="neutral">Not configured</Badge>
                      <span className="soft">Alerts stay in-app only.</span>
                    </>
                  )}
                </div>
                <label className="field">
                  <span>Webhook URL</span>
                  <input
                    type="url"
                    value={webhookInput}
                    onChange={(event) => setWebhookInput(event.target.value)}
                    placeholder={settings.configured ? 'Enter a new URL to replace it' : 'https://hooks.example.com/…'}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <small>
                    The saved URL is masked everywhere in the panel. Submit an empty field to clear it.
                  </small>
                </label>
                <div className="alerts-form-actions">
                  <button type="submit" className="btn" disabled={busy === 'webhook'}>
                    {busy === 'webhook' ? 'Saving…' : 'Save webhook'}
                  </button>
                </div>
              </form>
            </Card>

            <Card
              title="Rules"
              subtitle="Tune thresholds and cooldowns inline. Paused rules are skipped by the scheduler and Evaluate now."
            >
              <State loading={alerts.loading && !data} error={alerts.error} onRetry={reload}>
                {rules.length ? (
                  <div className="alerts-rules">
                    {rules.map((rule) => {
                      const kind = kindByKey[rule.kind];
                      const draft = editFor(rule);
                      const saving = busy === rule.id + ':save';
                      const toggling = busy === rule.id + ':toggle';
                      const deleting = busy === rule.id + ':delete';
                      return (
                        <article key={rule.id} className={'alerts-rule' + (rule.enabled ? '' : ' is-paused')}>
                          <div className="alerts-rule-head">
                            <strong>{rule.name}</strong>
                            <div className="alerts-rule-badges">
                              <Badge tone="neutral">{rule.kindLabel}</Badge>
                              <Badge tone={SEVERITY_TONE[rule.severity] || 'neutral'}>{rule.severity}</Badge>
                              <Badge tone={rule.enabled ? 'good' : 'neutral'}>
                                {rule.enabled ? 'enabled' : 'paused'}
                              </Badge>
                            </div>
                          </div>
                          {kind ? <p className="alerts-rule-desc">{kind.description}</p> : null}
                          <div className="alerts-meta">
                            <span>
                              Threshold{' '}
                              <strong>{formatValue(rule.kind, rule.threshold, kinds)}</strong>
                            </span>
                            {kind?.windowed ? <span>Window {rule.windowMinutes}m</span> : null}
                            <span>Cooldown {rule.cooldownMinutes}m</span>
                            {rule.webhook?.configured ? (
                              <span>
                                Webhook via {rule.webhook.source}:{' '}
                                <span className="soft">{rule.webhook.host || 'custom'}</span>
                              </span>
                            ) : (
                              <span className="soft">In-app only</span>
                            )}
                            {rule.lastTriggeredAt ? (
                              <span className="soft">Last raised {relativeTime(rule.lastTriggeredAt)}</span>
                            ) : null}
                          </div>

                          <div className="alerts-rule-edit">
                            <label className="field">
                              <span>Threshold</span>
                              <input
                                type="number"
                                step="any"
                                value={draft.threshold}
                                onChange={(event) => changeEdit(rule, 'threshold', event.target.value)}
                              />
                            </label>
                            {kind?.windowed ? (
                              <label className="field">
                                <span>Window (min)</span>
                                <input
                                  type="number"
                                  min="1"
                                  max="10080"
                                  value={draft.windowMinutes}
                                  onChange={(event) => changeEdit(rule, 'windowMinutes', event.target.value)}
                                />
                              </label>
                            ) : null}
                            <label className="field">
                              <span>Cooldown (min)</span>
                              <input
                                type="number"
                                min="0"
                                max="10080"
                                value={draft.cooldownMinutes}
                                onChange={(event) => changeEdit(rule, 'cooldownMinutes', event.target.value)}
                              />
                            </label>
                            <div className="alerts-rule-buttons">
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => saveRule(rule)}
                                disabled={saving}
                              >
                                {saving ? 'Saving…' : 'Save'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost"
                                onClick={() => toggleRule(rule)}
                                disabled={toggling}
                              >
                                {toggling ? '…' : rule.enabled ? 'Pause' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                className={'btn btn-sm ' + (confirmDelete === rule.id ? 'btn-danger' : 'btn-ghost')}
                                onClick={() => removeRule(rule)}
                                disabled={deleting}
                              >
                                {deleting ? 'Deleting…' : confirmDelete === rule.id ? 'Confirm delete' : 'Delete'}
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="empty">
                    <strong>No rules yet.</strong>
                    <small>Create one on the left — for example a daily spend ceiling with a webhook.</small>
                  </div>
                )}
              </State>
            </Card>
          </div>
        </div>
      </Page>
    </Shell>
  );
}
