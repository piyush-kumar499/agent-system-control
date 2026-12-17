'use client';

import { useEffect, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Page, State } from '@/components/Ui';
import { api, getToken } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

export default function SettingsPage() {
  const { data, error, loading, reload } = useLoad('/api/settings');
  const escalations = useLoad('/api/escalations');
  const [cap, setCap] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [dryRun, setDryRun] = useState(null);
  const [cleanupBusy, setCleanupBusy] = useState(false);

  const runDryRun = async () => {
    setCleanupBusy(true);
    try {
      setDryRun(await api('/api/office/cleanup/dry-run'));
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCleanupBusy(false);
    }
  };

  const downloadBackup = async () => {
    setCleanupBusy(true);
    try {
      const base = (process.env.NEXT_PUBLIC_AGENT_API_URL || 'http://127.0.0.1:4000').replace(/\/$/, '');
      const response = await fetch(`${base}/api/office/cleanup/backup`, {
        headers: { authorization: `Bearer ${getToken()}` },
      });
      if (!response.ok) throw new Error(`Download failed (${response.status})`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `agent-cleanup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setMessage('Backup downloaded. Save a copy before running the cleanup.');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCleanupBusy(false);
    }
  };

  const executeCleanup = async () => {
    if (!window.confirm('Delete the failed rows listed in the dry run? This cannot be undone. Confirm only after saving the backup.')) return;
    setCleanupBusy(true);
    try {
      const result = await api('/api/office/cleanup/execute', { method: 'POST' });
      setMessage(`Deleted ${result.deletedWork} work rows and ${result.deletedActivityTied + result.deletedActivityUntied} error entries.`);
      setDryRun(null);
    } catch (err) {
      setMessage(err.message);
    } finally {
      setCleanupBusy(false);
    }
  };

  useEffect(() => {
    if (data?.globalDailyCapUsd !== undefined) setCap(String(data.globalDailyCapUsd));
  }, [data]);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: { globalDailyCapUsd: Number(cap) },
      });
      await reload();
      setMessage('Global cap saved.');
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <Page title="Settings" subtitle="Global guardrails, connection mode and escalations.">
        <State loading={loading} error={error}>
          <Card title="Global daily cap (USD)">
            <form className="inline-form" onSubmit={save}>
              <Field label="Cap per day across all agents">
                <input type="number" step="0.01" min="0" value={cap} onChange={(e) => setCap(e.target.value)} />
              </Field>
              <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
              {message ? <span className="muted">{message}</span> : null}
            </form>
            <p className="muted">Edulari connection: <Badge tone={data?.mode === 'live' ? 'good' : 'warn'}>{data?.mode}</Badge></p>
          </Card>

          <Card title="Credential policy">
            <ul className="muted">
              <li>API keys and SMTP credentials are entered by Piyush through server configuration.</li>
              <li>Per-agent keys are encrypted at rest and masked here; they are never displayed again.</li>
              <li>No credential is stored in code, this document or chat.</li>
            </ul>
          </Card>

          <Card title="Failed-row cleanup">
            <p className="muted">Dry run is read-only. Download the backup before deleting anything.</p>
            <div className="row-actions">
              <button type="button" className="btn-ghost" disabled={cleanupBusy} onClick={runDryRun}>Run dry run</button>
              <button type="button" className="btn-ghost" disabled={cleanupBusy} onClick={downloadBackup}>Download backup</button>
              <button type="button" className="btn-danger" disabled={cleanupBusy || !dryRun} onClick={executeCleanup}>Execute cleanup</button>
            </div>
            {dryRun ? (
              <pre className="dry-run">{JSON.stringify(dryRun.counts, null, 2)}</pre>
            ) : null}
          </Card>

          <Card title="Escalations to Piyush">
            <State loading={escalations.loading} error={escalations.error} empty={!escalations.data?.length ? 'No escalations yet.' : null}>
              <table>
                <thead><tr><th>When</th><th>Agent</th><th>Kind</th><th>Question</th></tr></thead>
                <tbody>
                  {(escalations.data || []).map((row) => (
                    <tr key={row.id}>
                      <td className="muted">{row.created_at}</td>
                      <td className="mono">{row.agent_id}</td>
                      <td>{row.kind}</td>
                      <td>{row.question}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </State>
          </Card>
        </State>
      </Page>
    </Shell>
  );
}
