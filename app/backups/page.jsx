'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Notice, Page, State, Stat, relativeTime, shortDate, useApi } from '@/components/Ui';
import { company, downloadBackup } from '@/lib/api';

/*
 * Backups & restore.
 *
 * A backup is one stored JSON snapshot of the operational tables. The list
 * shows metadata only; the payload leaves the server solely through the
 * owner-only download endpoint. Restoring is two-step, takes an automatic
 * pre-restore safety copy first, and leaves backups, sessions, heartbeats and
 * the audit trail untouched so the restore itself is recorded.
 */

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const value = n / 1024 ** index;
  return value.toFixed(index === 0 ? 0 : value >= 10 ? 1 : 2) + ' ' + units[index];
}

function kindLabel(kind) {
  if (kind === 'pre-restore') return 'pre-restore safety copy';
  return kind || 'manual';
}

export default function BackupsPage() {
  const backups = useApi(() => company.backups(), []);
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirmRestoreId, setConfirmRestoreId] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');

  const data = backups.data;
  const rows = data?.backups || [];
  const snapshotTables = data?.snapshotTables || 0;
  const excludedTables = data?.excludedTables || [];
  const limits = data?.limits || { label: 120, note: 500 };

  const latest = rows[0] || null;
  const preRestoreCount = rows.filter((row) => row.kind === 'pre-restore').length;
  const restoredRows = rows
    .filter((row) => row.restoredAt)
    .sort((a, b) => Date.parse(b.restoredAt) - Date.parse(a.restoredAt));
  const lastRestored = restoredRows[0] || null;

  const flash = (message) => {
    setNotice(message);
    setError('');
  };
  const fail = (err, fallback) => {
    setError(err?.message || fallback);
    setNotice('');
  };

  const refresh = async () => {
    setConfirmRestoreId('');
    setConfirmDeleteId('');
    await backups.reload();
  };

  const createBackupNow = async (event) => {
    event.preventDefault();
    setBusy('create');
    setNotice('');
    setError('');
    try {
      const created = await company.createBackup({
        label: label.trim() || undefined,
        note: note.trim() || undefined,
      });
      setLabel('');
      setNote('');
      flash(
        'Created ' +
          (created.label || 'backup') +
          ' with ' +
          created.rowCount +
          ' rows from ' +
          created.tableCount +
          ' tables (' +
          formatBytes(created.sizeBytes) +
          ').',
      );
      await backups.reload();
    } catch (err) {
      fail(err, 'Could not create the backup.');
    } finally {
      setBusy('');
    }
  };

  const download = async (backup) => {
    setBusy('download:' + backup.id);
    setNotice('');
    setError('');
    try {
      const { blob, filename } = await downloadBackup(backup.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      flash('Downloaded ' + filename + ' (' + formatBytes(blob.size) + ').');
    } catch (err) {
      fail(err, 'Could not download that backup.');
    } finally {
      setBusy('');
    }
  };

  const restore = async (backup) => {
    if (confirmRestoreId !== backup.id) {
      setConfirmRestoreId(backup.id);
      setConfirmDeleteId('');
      setNotice('');
      setError('');
      return;
    }
    setBusy('restore:' + backup.id);
    setNotice('');
    setError('');
    try {
      const result = await company.restoreBackup(backup.id);
      setConfirmRestoreId('');
      const safety = result.safetyBackup;
      flash(
        'Restored ' +
          (backup.label || backup.id) +
          ': ' +
          result.totalRows +
          ' row' +
          (result.totalRows === 1 ? '' : 's') +
          ' restored and ' +
          result.totalDeleted +
          ' live row' +
          (result.totalDeleted === 1 ? '' : 's') +
          ' replaced in ' +
          result.durationMs +
          'ms. ' +
          (safety
            ? 'A safety copy of the previous state was saved as "' + (safety.label || safety.id) + '".'
            : '') +
          ' The audit trail and auth sessions were kept.',
      );
      await backups.reload();
    } catch (err) {
      setConfirmRestoreId('');
      fail(err, 'Could not restore that backup.');
    } finally {
      setBusy('');
    }
  };

  const remove = async (backup) => {
    if (confirmDeleteId !== backup.id) {
      setConfirmDeleteId(backup.id);
      setConfirmRestoreId('');
      setNotice('');
      setError('');
      return;
    }
    setBusy('delete:' + backup.id);
    setNotice('');
    setError('');
    try {
      await company.deleteBackup(backup.id);
      setConfirmDeleteId('');
      flash('Deleted backup ' + (backup.label || backup.id) + '.');
      await backups.reload();
    } catch (err) {
      setConfirmDeleteId('');
      fail(err, 'Could not delete that backup.');
    } finally {
      setBusy('');
    }
  };

  return (
    <Shell pathname="/backups">
      <Page
        eyebrow="Setup"
        title="Backups & restore"
        subtitle="Portable JSON snapshots of the company's operational tables. Restores run in one transaction, replace only the tables in the backup, and always keep a safety copy of the state they replace."
        actions={
          <>
            {data ? (
              <span className="soft">
                {snapshotTables} tables per snapshot
              </span>
            ) : null}
            <button type="button" className="btn btn-quiet" onClick={refresh} disabled={backups.loading}>
              Refresh
            </button>
          </>
        }
      >
        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <div className="grid grid-4 ops-stats">
          <Stat
            label="Backups stored"
            value={String(rows.length)}
            note={preRestoreCount ? preRestoreCount + ' automatic pre-restore copy' + (preRestoreCount === 1 ? '' : 's') : 'All manual snapshots'}
          />
          <Stat
            label="Latest backup"
            value={latest ? relativeTime(latest.createdAt) : 'None'}
            note={latest ? formatBytes(latest.sizeBytes) + ' | ' + latest.rowCount + ' rows' : 'Create the first backup'}
            tone={latest ? 'good' : 'warn'}
          />
          <Stat
            label="Safety copies"
            value={String(preRestoreCount)}
            note="Created automatically before every restore"
          />
          <Stat
            label="Last restored"
            value={lastRestored ? relativeTime(lastRestored.restoredAt) : 'Never'}
            note={
              lastRestored
                ? (lastRestored.label || lastRestored.id) + ' by ' + (lastRestored.restoredBy || 'owner')
                : 'No restore has been run yet'
            }
          />
        </div>

        <Card
          title="Create a backup"
          subtitle="Snapshots every operational table into one JSON document stored in the database. No secrets are returned in lists or audit entries."
        >
          <form className="backups-form" onSubmit={createBackupNow}>
            <Field label="Label (optional)" hint="Shown in the list. Defaults to the UTC timestamp.">
              <input
                type="text"
                value={label}
                maxLength={limits.label}
                placeholder="e.g. Before pricing migration"
                onChange={(event) => setLabel(event.target.value)}
              />
            </Field>
            <Field label="Note (optional)" hint="Why this snapshot exists. Keep it short.">
              <input
                type="text"
                value={note}
                maxLength={limits.note}
                placeholder="What changed or what you are about to try"
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            <div className="backups-form-action">
              <button type="submit" className="btn" disabled={busy === 'create'}>
                {busy === 'create' ? 'Creating backup...' : 'Create backup'}
              </button>
            </div>
          </form>
          <div className="backups-coverage">
            <div className="backups-coverage-main">
              <strong>{snapshotTables} tables snapshotted</strong>
              <span>
                Providers, keys and models, agents and teams, tasks, courses, blogs, research, images,
                comms, alerts, charter, prompt versions and settings.
              </span>
            </div>
            <div className="backups-excluded">
              <span>Never touched or included:</span>
              {excludedTables.map((table) => (
                <code key={table}>{table}</code>
              ))}
            </div>
            <p className="backups-policy">
              Restores are owner-only and need an explicit confirmation. Before a restore runs, the current
              state is saved automatically as a pre-restore safety copy. The restore itself, the actor and
              per-table row counts are recorded in the audit log; payloads and key values never are.
            </p>
          </div>
        </Card>

        <State loading={backups.loading && !data} error={backups.error} onRetry={refresh}>
          <Card
            title="Stored backups"
            subtitle="Newest first. Download returns the full JSON file for owner sessions only; restore replaces live rows with the snapshot."
          >
            {rows.length ? (
              <div className="backups-list">
                {rows.map((backup) => {
                  const restoring = busy === 'restore:' + backup.id;
                  const downloading = busy === 'download:' + backup.id;
                  const deleting = busy === 'delete:' + backup.id;
                  const confirmingRestore = confirmRestoreId === backup.id;
                  const confirmingDelete = confirmDeleteId === backup.id;
                  return (
                    <div
                      key={backup.id}
                      className={
                        'backup-item' +
                        (confirmingRestore ? ' is-confirming' : '') +
                        (confirmingDelete ? ' is-deleting' : '')
                      }
                    >
                      <div className="backup-main">
                        <div className="backup-title-line">
                          <h3>{backup.label || backup.id}</h3>
                          <Badge tone={backup.kind === 'pre-restore' ? 'warn' : 'neutral'}>
                            {kindLabel(backup.kind)}
                          </Badge>
                          <Badge tone={backup.status === 'ready' ? 'good' : 'bad'}>
                            {backup.status || 'ready'}
                          </Badge>
                        </div>
                        {backup.note ? <p className="backup-note">{backup.note}</p> : null}
                        <div className="backup-meta">
                          <span>Created {shortDate(backup.createdAt)}</span>
                          <span>{relativeTime(backup.createdAt)}</span>
                          <span>by {backup.createdBy || 'owner'}</span>
                          <span>{backup.tableCount} tables</span>
                          <span>{backup.rowCount} rows</span>
                          <span>{formatBytes(backup.sizeBytes)}</span>
                        </div>
                        <code className="backup-id">{backup.id}</code>
                        {backup.restoredAt ? (
                          <p className="backup-restored">
                            Last restored {shortDate(backup.restoredAt)} by {backup.restoredBy || 'owner'}
                          </p>
                        ) : null}
                      </div>

                      <div className="backup-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => download(backup)}
                          disabled={downloading || restoring || deleting}
                        >
                          {downloading ? 'Downloading...' : 'Download JSON'}
                        </button>
                        <button
                          type="button"
                          className={'btn btn-sm ' + (confirmingRestore ? 'btn-danger' : '')}
                          onClick={() => restore(backup)}
                          disabled={restoring || deleting || busy.startsWith('download:')}
                        >
                          {restoring
                            ? 'Restoring...'
                            : confirmingRestore
                              ? 'Confirm restore - replace live data'
                              : 'Restore'}
                        </button>
                        {confirmingRestore ? (
                          <button
                            type="button"
                            className="btn btn-quiet btn-sm"
                            onClick={() => setConfirmRestoreId('')}
                            disabled={restoring}
                          >
                            Cancel
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className={'btn btn-sm ' + (confirmingDelete ? 'btn-danger' : 'btn-quiet')}
                          onClick={() => remove(backup)}
                          disabled={deleting || restoring || downloading}
                        >
                          {deleting ? 'Deleting...' : confirmingDelete ? 'Confirm delete' : 'Delete'}
                        </button>
                        {confirmingDelete ? (
                          <button
                            type="button"
                            className="btn btn-quiet btn-sm"
                            onClick={() => setConfirmDeleteId('')}
                            disabled={deleting}
                          >
                            Cancel
                          </button>
                        ) : null}
                      </div>

                      {confirmingRestore ? (
                        <div className="backup-confirm">
                          <Notice tone="warn">
                            Restoring replaces the current rows of every table in this snapshot with the
                            snapshot's rows. A safety copy of the live state is saved first, and the audit
                            log, backups, sessions and heartbeats are kept. Anything written after{' '}
                            {shortDate(backup.createdAt)} in those tables will be gone.
                          </Notice>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="empty">
                <strong>No backups yet.</strong>
                <small>Create one above before risky changes, or let a restore keep a safety copy automatically.</small>
              </div>
            )}
          </Card>
        </State>
      </Page>
    </Shell>
  );
}
