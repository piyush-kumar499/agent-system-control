'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Page, State, StatusBadge, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

function Detail({ label, value }) {
  if (!value) return null;
  return (
    <div>
      <span>{label}</span>
      <strong style={{ fontSize: 12.5, whiteSpace: 'pre-wrap' }}>{value}</strong>
    </div>
  );
}

export default function OwnerPage() {
  const approvals = useApi(() => company.approvals(), []);
  const [busy, setBusy] = useState('');
  const [notes, setNotes] = useState({});
  const [error, setError] = useState(null);

  const decide = async (id, approved) => {
    setBusy(id);
    setError(null);
    try {
      await company.decide(id, approved, notes[id] || '');
      await approvals.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <Shell pathname="/owner">
      <Page
        eyebrow="Owner"
        title="Approvals"
        subtitle="Nothing structural happens without you. Agents are created and deleted only after a decision here."
        actions={
          <a className="btn btn-ghost" href="/inbox">
            Owner inbox
          </a>
        }
      >
        <State loading={approvals.loading} error={approvals.error || error} onRetry={approvals.reload}>
          {approvals.data?.length ? (
            <div className="grid grid-2">
              {approvals.data.map((item) => (
                <Card
                  key={item.id}
                  title={item.title}
                  subtitle={`${item.kind} · requested by ${item.requestedRole || 'company'} · ${relativeTime(item.createdAt)}`}
                  actions={<StatusBadge status={item.status} />}
                >
                  {item.summary ? <p className="soft">{item.summary}</p> : null}

                  {item.payload ? (
                    <div className="kv" style={{ marginTop: 10 }}>
                      <Detail label="Name" value={item.payload.name} />
                      <Detail label="Role" value={item.payload.role} />
                      <Detail label="Team" value={item.payload.team} />
                      <Detail label="Reason" value={item.payload.reason} />
                      <Detail label="Draft" value={item.payload.title} />
                    </div>
                  ) : null}

                  {item.status === 'pending' ? (
                    <>
                      <div className="field" style={{ marginTop: 14 }}>
                        <span>Note (optional)</span>
                        <input
                          value={notes[item.id] || ''}
                          onChange={(e) => setNotes({ ...notes, [item.id]: e.target.value })}
                          placeholder="Why, or what to change"
                        />
                      </div>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn"
                          onClick={() => decide(item.id, true)}
                          disabled={busy === item.id}
                        >
                          {busy === item.id ? 'Working…' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => decide(item.id, false)}
                          disabled={busy === item.id}
                        >
                          Reject
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="soft" style={{ marginTop: 12, fontSize: 12.5 }}>
                      Decided {relativeTime(item.decidedAt)}
                      {item.decidedBy ? ` by ${item.decidedBy}` : ''}
                      {item.decisionNote ? ` — ${item.decisionNote}` : ''}
                    </p>
                  )}
                </Card>
              ))}
            </div>
          ) : (
            <Card>
              <div className="empty">
                <strong>Nothing waiting on you.</strong>
                <small>
                  The CEO and Manager can propose new agents or flag rejected drafts. Those proposals appear here and
                  never execute on their own.
                </small>
              </div>
            </Card>
          )}
        </State>

        <Card
          title="How this works"
          subtitle="The guardrails you asked for, in one place."
        >
          <ul className="listing">
            <li>
              <span className="listing-main">
                <strong>Agents are never created automatically</strong>
                <small>CEO or Manager proposes, you decide, then the agent exists.</small>
              </span>
              <Badge tone="good">Enforced</Badge>
            </li>
            <li>
              <span className="listing-main">
                <strong>Deletion always needs you</strong>
                <small>Dismissing an agent stops their work but keeps everything they published.</small>
              </span>
              <Badge tone="good">Enforced</Badge>
            </li>
            <li>
              <span className="listing-main">
                <strong>Publishing runs after review</strong>
                <small>Agent drafts, a lead reviews, then the piece goes live on Edulari.</small>
              </span>
              <Badge tone="good">Enforced</Badge>
            </li>
          </ul>
        </Card>
      </Page>
    </Shell>
  );
}
