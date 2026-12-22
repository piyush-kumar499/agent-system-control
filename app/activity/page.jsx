'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Page, State, StatusBadge, money, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

export default function ActivityPage() {
  const tasks = useApi(() => company.tasks('?limit=120'), []);
  const activity = useApi(() => company.activity(120), []);
  const [status, setStatus] = useState('all');
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);

  const rows = (tasks.data || []).filter((task) => status === 'all' || task.status === status);

  const publish = async (task) => {
    setBusy(task.id);
    setMessage(null);
    try {
      await company.publishTask(task.id);
      setMessage(`Published “${task.title}”.`);
      await tasks.reload();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy('');
    }
  };

  const reject = async (task) => {
    setBusy(task.id);
    try {
      await company.rejectTask(task.id, 'Rejected from the activity page');
      await tasks.reload();
    } finally {
      setBusy('');
    }
  };

  return (
    <Shell pathname="/activity">
      <Page
        eyebrow="Work"
        title="Activity"
        subtitle="Every draft in flight, what it is, and what happened to it. You can ship or drop a draft by hand here."
        actions={
          <a className="btn btn-ghost" href="/teams">
            Teams
          </a>
        }
      >
        <RangeStatsBar sections={['tasks','activity']} />
        <div className="tabs">
          {['all', 'assigned', 'waiting', 'review', 'revise', 'published', 'failed'].map((value) => (
            <button
              key={value}
              type="button"
              className={`tab${status === value ? ' is-active' : ''}`}
              onClick={() => setStatus(value)}
            >
              {value === 'all' ? 'Everything' : value}
            </button>
          ))}
        </div>

        {message ? <p className="notice notice--ok">{message}</p> : null}

        <Card title="Work items" subtitle="Drafts the company produced.">
          <State loading={tasks.loading} error={tasks.error} onRetry={tasks.reload}>
            {rows.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Agent</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th>Updated</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((task) => (
                      <tr key={task.id}>
                        <td>
                          <button
                            type="button"
                            className="btn btn-quiet btn-sm"
                            style={{ padding: 0, fontWeight: 600 }}
                            onClick={() => setOpen(open === task.id ? null : task.id)}
                          >
                            {task.title}
                          </button>
                          {open === task.id && task.output ? (
                            <div className="draft-preview">
                              {task.output.kind === 'course'
                                ? [
                                    task.output.title,
                                    task.output.shortDescription,
                                    '',
                                    ...(task.output.sections || []).map(
                                      (s) => `# ${s.title}\n${(s.lessons || []).map((l) => `- ${l.title} (${l.type})`).join('\n')}`,
                                    ),
                                  ].join('\n')
                                : task.output.content || task.output.body || 'No preview'}
                            </div>
                          ) : null}
                          {open === task.id && task.reviewNotes ? (
                            <small className="soft" style={{ display: 'block', marginTop: 6 }}>
                              Reviewer: {task.reviewNotes}
                            </small>
                          ) : null}
                        </td>
                        <td className="soft">{task.agentName}</td>
                        <td>
                          <Badge>{task.type}</Badge>
                        </td>
                        <td>
                          <StatusBadge status={task.status} />
                        </td>
                        <td className="soft">{relativeTime(task.updatedAt)}</td>
                        <td>
                          <span className="row-actions">
                            {task.output && task.status !== 'published' ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => publish(task)}
                                disabled={busy === task.id}
                              >
                                {busy === task.id ? '…' : 'Publish'}
                              </button>
                            ) : null}
                            {task.status !== 'published' ? (
                              <button
                                type="button"
                                className="btn btn-quiet btn-sm"
                                onClick={() => reject(task)}
                                disabled={busy === task.id}
                              >
                                Drop
                              </button>
                            ) : null}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                Nothing here yet. Run a cycle from the <a href="/">dashboard</a> to produce the first drafts.
              </div>
            )}
          </State>
        </Card>

        <Card title="Raw log" subtitle="The agent log, newest first.">
          <State loading={activity.loading} error={activity.error} onRetry={activity.reload}>
            {activity.data?.length ? (
              <ul className="timeline">
                {activity.data.slice(0, 40).map((row) => (
                  <li key={row.id}>
                    <time>{relativeTime(row.created_at)}</time>
                    <span>
                      <span className={`level level-${row.level}`}>{row.level}</span>
                      {row.message}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty">No log entries yet.</div>
            )}
          </State>
        </Card>
      </Page>
    </Shell>
  );
}
