'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Page, State, StatusBadge, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

const KIND_LABEL = {
  risk: 'Risk flagged',
  budget: 'Budget notice',
  decision: 'Your decision',
  message: 'Message',
  direction: 'Direction',
  report: 'Report',
};

export default function InboxPage() {
  const inbox = useApi(() => company.inbox(), []);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!draft.trim()) return;
    setBusy(true);
    try {
      await company.postThread('owner', draft.trim());
      setDraft('');
      await inbox.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell pathname="/inbox">
      <Page
        eyebrow="Owner"
        title="Inbox"
        subtitle="Everything the company wants you to read: risks, budget notices, decisions and replies. Not the same thing as approvals."
        actions={
          <a className="btn btn-ghost" href="/owner">
            Approvals
          </a>
        }
      >
        <div className="split">
          <Card title="Messages" subtitle="From the CEO, the Manager and your own decisions.">
            <div className="composer" style={{ marginTop: 0, marginBottom: 16 }}>
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Reply to the company…"
              />
              <button type="button" className="btn" onClick={send} disabled={busy || !draft.trim()}>
                {busy ? 'Sending…' : 'Send'}
              </button>
            </div>
            <State loading={inbox.loading} error={inbox.error} onRetry={inbox.reload}>
              {inbox.data?.messages?.length ? (
                <div className="thread">
                  {inbox.data.messages.map((message) => (
                    <div key={message.id} className={`msg msg--${message.fromRole}`}>
                      <div className="msg-head">
                        <strong>{message.fromName || message.fromRole}</strong>
                        <span>· {KIND_LABEL[message.kind] || message.kind}</span>
                        <span>· {relativeTime(message.createdAt)}</span>
                      </div>
                      <div className="msg-body">{message.body}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty">
                  Nothing here yet. The CEO writes when there is a risk, a budget notice or something that needs you.
                </div>
              )}
            </State>
          </Card>

          <div>
            <Card
              title="Pending decisions"
              subtitle="A short mirror of the approvals page."
              actions={
                <a className="btn btn-quiet btn-sm" href="/owner">
                  Decide
                </a>
              }
            >
              {inbox.data?.approvals?.filter((a) => a.status === 'pending').length ? (
                <ul className="listing">
                  {inbox.data.approvals
                    .filter((a) => a.status === 'pending')
                    .slice(0, 6)
                    .map((item) => (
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
                <div className="empty">Nothing pending.</div>
              )}
            </Card>

            <Card title="Recent cycles" subtitle="What the company did on its own clock.">
              {inbox.data?.runs?.length ? (
                <ul className="listing">
                  {inbox.data.runs.slice(0, 8).map((run) => (
                    <li key={run.id}>
                      <span className="listing-main">
                        <strong>{run.summary || run.kind}</strong>
                        <small>{relativeTime(run.createdAt)}</small>
                      </span>
                      <Badge tone={run.status === 'done' ? 'good' : run.status === 'warn' ? 'warn' : 'bad'}>
                        {run.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="empty">No cycles yet.</div>
              )}
            </Card>
          </div>
        </div>
      </Page>
    </Shell>
  );
}
