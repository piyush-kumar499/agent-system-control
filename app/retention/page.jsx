'use client';

import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Notice, Page, State, Stat, relativeTime, shortDate, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Retention controls.
 *
 * The owner sets how many days of history each high-volume table keeps
 * (0 = keep forever), previews how many rows a sweep would remove, and can
 * purge on demand or let the company loop sweep once a day. Rows are deleted
 * by age only; agents, teams, tasks and content are never touched.
 */

const MAX_DAYS = 3650;

function toForm(policy) {
  const next = { autoRun: Boolean(policy?.autoRun) };
  for (const key of [
    'activityDays',
    'spendDays',
    'auditDays',
    'notificationsDays',
    'commDays',
    'sessionsDays',
    'syncStateDays',
  ]) {
    next[key] = policy && policy[key] !== undefined ? String(policy[key]) : '';
  }
  return next;
}

export default function RetentionPage() {
  const retention = useApi(() => company.retention(), []);
  const reload = retention.reload;
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState('');
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const data = retention.data;
  const policy = data?.policy || null;
  const preview = data?.preview || { rows: [], totalEligible: 0 };
  const lastRun = data?.lastRun || null;

  const policyKey = policy ? JSON.stringify(policy) : '';
  useEffect(() => {
    if (policy) setForm(toForm(policy));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policyKey]);

  const fields = [
    { key: 'activity', field: 'activityDays' },
    { key: 'spend', field: 'spendDays' },
    { key: 'audit', field: 'auditDays' },
    { key: 'notifications', field: 'notificationsDays' },
    { key: 'comm', field: 'commDays' },
    { key: 'sessions', field: 'sessionsDays' },
    { key: 'syncState', field: 'syncStateDays' },
  ];

  const rows = fields.map((entry) => preview.rows.find((row) => row.key === entry.key)).filter(Boolean);
  const totalRows = rows.reduce((sum, row) => sum + Number(row.total || 0), 0);
  const eligibleRows = rows.reduce((sum, row) => sum + Number(row.eligible || 0), 0);
  const keptRows = rows.reduce((sum, row) => sum + Number(row.kept || 0), 0);

  const flash = (message) => {
    setNotice(message);
    setError('');
  };
  const fail = (err, fallback) => {
    setError(err?.message || fallback);
    setNotice('');
  };

  const savePolicy = async (event) => {
    event.preventDefault();
    if (!form) return;
    const payload = { autoRun: Boolean(form.autoRun) };
    for (const entry of fields) {
      const raw = String(form[entry.field] ?? '').trim();
      const days = Number(raw);
      if (raw === '' || !Number.isInteger(days) || days < 0 || days > MAX_DAYS) {
        fail(null, 'Each retention window must be a whole number of days between 0 and 3650 (0 keeps forever).');
        return;
      }
      payload[entry.field] = days;
    }
    setBusy('save');
    try {
      await company.saveRetention(payload);
      setConfirmPurge(false);
      flash('Retention policy saved.');
      await reload();
    } catch (err) {
      fail(err, 'Could not save the retention policy.');
    } finally {
      setBusy('');
    }
  };

  const purgeNow = async () => {
    if (!confirmPurge) {
      setConfirmPurge(true);
      return;
    }
    setBusy('purge');
    try {
      const result = await company.purgeRetention();
      setConfirmPurge(false);
      const breakdown = Object.entries(result.deleted || {})
        .filter(([, count]) => Number(count) > 0)
        .map(([key, count]) => key + ' ' + count)
        .join(', ');
      flash(
        `Purged ${result.totalDeleted} row${result.totalDeleted === 1 ? '' : 's'}` +
          (breakdown ? ` (${breakdown})` : ' — nothing was older than its cutoff') +
          '.',
      );
      await reload();
    } catch (err) {
      fail(err, 'Could not run the retention purge.');
    } finally {
      setBusy('');
    }
  };

  const refresh = async () => {
    setConfirmPurge(false);
    setNotice('');
    setError('');
    await reload();
  };

  return (
    <Shell pathname="/retention">
      <Page
        eyebrow="Setup"
        title="Retention controls"
        subtitle="How long high-volume history is kept. Preview what a sweep would remove before anything is deleted — purges are audited and only touch rows past each table's cutoff."
        actions={
          <>
            {data?.preview?.generatedAt ? (
              <span className="soft">Previewed {relativeTime(data.preview.generatedAt)}</span>
            ) : null}
            <button type="button" className="btn btn-quiet" onClick={refresh} disabled={retention.loading}>
              Refresh
            </button>
          </>
        }
      >
        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <div className="grid grid-4 ops-stats">
          <Stat label="Rows tracked" value={String(totalRows)} note="Across seven history tables" />
          <Stat
            label="Eligible to purge"
            value={String(eligibleRows)}
            note="Older than the current cutoffs"
            tone={Number(eligibleRows) > 0 ? 'warn' : 'good'}
          />
          <Stat label="Kept" value={String(keptRows)} note="Inside the retention window" tone="good" />
          <Stat
            label="Last sweep"
            value={data?.lastRunAt ? relativeTime(data.lastRunAt) : 'Never'}
            note={lastRun ? `${lastRun.totalDeleted} row(s) removed by ${lastRun.actor || 'owner'}` : 'No purge recorded yet'}
          />
        </div>

        <State loading={retention.loading && !data} error={retention.error} onRetry={refresh}>
          {data ? (
            <div className="ret-layout">
              <Card
                title="Retention policy"
                subtitle="Days of history to keep per table. Set 0 to keep rows forever; changing a window only takes effect on the next purge."
              >
                <form className="ret-form" onSubmit={savePolicy}>
                  <div className="ret-rows">
                    {rows.map((row) => {
                      const entry = fields.find((field) => field.key === row.key);
                      const value = form ? form[entry.field] : String(row.days);
                      const days = Number(value);
                      const willCut = Number.isFinite(days) && days > 0;
                      return (
                        <div key={row.key} className="ret-row">
                          <div className="ret-row-main">
                            <div className="ret-row-title">
                              <strong>{row.label}</strong>
                              <code className="ret-table">{row.table}</code>
                            </div>
                            <p className="ret-desc">{row.description}</p>
                            <div className="ret-counts">
                              <span>
                                Total <strong>{row.total}</strong>
                              </span>
                              <span>
                                Eligible <strong className={row.eligible > 0 ? 'ret-eligible' : ''}>{row.eligible}</strong>
                              </span>
                              <span>
                                Kept <strong>{row.kept}</strong>
                              </span>
                              {willCut ? (
                                <Badge tone={row.eligible > 0 ? 'warn' : 'good'}>
                                  {row.eligible > 0 ? `${row.eligible} would be deleted` : 'nothing to delete'}
                                </Badge>
                              ) : (
                                <Badge tone="neutral">keep forever</Badge>
                              )}
                            </div>
                          </div>
                          <label className="field ret-days">
                            <span>Keep (days)</span>
                            <input
                              type="number"
                              min="0"
                              max={MAX_DAYS}
                              step="1"
                              value={value}
                              onChange={(event) =>
                                setForm((current) => ({ ...current, [entry.field]: event.target.value }))
                              }
                            />
                            <small>{willCut ? 'older rows are removed' : 'kept forever'}</small>
                          </label>
                        </div>
                      );
                    })}
                  </div>

                  <label className="ret-auto">
                    <input
                      type="checkbox"
                      checked={Boolean(form?.autoRun)}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, autoRun: event.target.checked }))
                      }
                    />
                    <span>
                      <strong>Auto-run daily</strong>
                      <small>
                        Let the company loop sweep at most once a day when rows are eligible. Off means
                        purges only happen when you press the button below.
                      </small>
                    </span>
                  </label>

                  <div className="ret-form-actions">
                    <button type="submit" className="btn" disabled={busy === 'save'}>
                      {busy === 'save' ? 'Saving…' : 'Save policy'}
                    </button>
                  </div>
                </form>
              </Card>

              <div className="ret-side">
                <Card
                  title="Purge now"
                  subtitle="Deletes only rows older than each table's cutoff using the saved policy. This cannot be undone."
                >
                  <div className="ret-purge">
                    <p>
                      <strong>{eligibleRows}</strong> row{eligibleRows === 1 ? '' : 's'} eligible right now
                      {eligibleRows > 0 ? ' — the oldest history past the cutoffs.' : ' — history is inside every window.'}
                    </p>
                    <div className="ret-purge-buttons">
                      <button
                        type="button"
                        className={'btn ' + (confirmPurge ? 'btn-danger' : '')}
                        onClick={purgeNow}
                        disabled={busy === 'purge' || eligibleRows === 0}
                      >
                        {busy === 'purge'
                          ? 'Purging…'
                          : confirmPurge
                            ? `Confirm purge — delete ${eligibleRows} row${eligibleRows === 1 ? '' : 's'}`
                            : `Purge ${eligibleRows} row${eligibleRows === 1 ? '' : 's'} now`}
                      </button>
                      {confirmPurge ? (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => setConfirmPurge(false)}
                          disabled={busy === 'purge'}
                        >
                          Cancel
                        </button>
                      ) : null}
                    </div>
                    <small className="soft">
                      Comm mentions are removed with their messages. Agents, teams, tasks, blogs, courses,
                      research, directives, escalations, providers and models are never deleted.
                    </small>
                  </div>
                </Card>

                <Card
                  title="Last sweep"
                  subtitle={lastRun ? `Recorded ${shortDate(lastRun.ranAt)}` : 'No retention sweep has run yet.'}
                >
                  {lastRun ? (
                    <div className="ret-last">
                      <div className="ret-counts">
                        <span>
                          Actor <strong>{lastRun.actor || 'owner'}</strong>
                        </span>
                        <span>
                          Total removed <strong>{lastRun.totalDeleted}</strong>
                        </span>
                      </div>
                      <div className="ret-breakdown">
                        {Object.entries(lastRun.deleted || {}).map(([key, count]) => (
                          <span key={key} className={'ret-breakdown-item' + (Number(count) > 0 ? ' has-rows' : '')}>
                            {key}: {count}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="empty">
                      The first purge will show exactly how many rows were removed per table here and in
                      the audit log.
                    </div>
                  )}
                </Card>
              </div>
            </div>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
