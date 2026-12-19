'use client';

import { useMemo, useState } from 'react';
import { Badge, Card, Field, Notice, Page, State, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

function Message({ message }) {
  if (message.kind === 'private-marker') {
    return (
      <div className="msg msg--private-marker">
        <div className="msg-body">{message.body}</div>
      </div>
    );
  }
  return (
    <div
      className={`msg msg--${message.fromRole}${message.toRole === 'owner' ? ' msg--to-owner' : ''}`}
    >
      <div className="msg-head">
        <strong>{message.fromName || message.fromRole}</strong>
        <span>→ {message.toRole || 'everyone'}</span>
        <span>· {relativeTime(message.createdAt)}</span>
      </div>
      <div className="msg-body">{message.body}</div>
    </div>
  );
}

export default function PrivateLine({ role }) {
  const kind = `owner-${role}`;
  const isCeo = role === 'ceo';
  const thread = useApi(() => company.thread(kind), [kind]);
  const people = useApi(() => company.people(), []);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [shareDraft, setShareDraft] = useState({ granteeRole: 'manager', granteeName: '', level: 'read' });
  const [shareBusy, setShareBusy] = useState('');

  const leader = thread.data?.leader;
  const shares = thread.data?.shares || [];
  const messages = thread.data?.messages || [];
  const agentNames = useMemo(
    () => (people.data || []).filter((p) => p.role !== 'ceo' && p.role !== 'manager').map((p) => p.name),
    [people.data],
  );

  const send = async () => {
    if (!draft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await company.postThread(kind, draft.trim());
      setDraft('');
      thread.setData(result);
      // The CEO/Manager answers on the cycle that the post kicks off.
      setTimeout(() => thread.reload().catch(() => {}), 1200);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const grant = async () => {
    setShareBusy('grant');
    setError(null);
    try {
      const body = { granteeRole: shareDraft.granteeRole, level: shareDraft.level };
      if (shareDraft.granteeName.trim()) body.granteeName = shareDraft.granteeName.trim();
      const next = await company.shareThread(kind, body);
      setShareDraft({ ...shareDraft, granteeName: '' });
      thread.setData({ ...thread.data, shares: next });
    } catch (err) {
      setError(err.message);
    } finally {
      setShareBusy('');
    }
  };

  const promote = async (share) => {
    setShareBusy(share.id);
    setError(null);
    try {
      const next = await company.shareThread(kind, {
        granteeRole: share.granteeRole,
        granteeId: share.granteeId || undefined,
        level: 'write',
      });
      thread.setData({ ...thread.data, shares: next });
    } catch (err) {
      setError(err.message);
    } finally {
      setShareBusy('');
    }
  };

  const revoke = async (share) => {
    setShareBusy(share.id);
    setError(null);
    try {
      const result = await company.revokeShare(share.id);
      thread.setData({ ...thread.data, shares: result.shares || [] });
    } catch (err) {
      setError(err.message);
    } finally {
      setShareBusy('');
    }
  };

  const personForShare = (share) => {
    if (share.granteeId) {
      return (people.data || []).find((p) => p.id === share.granteeId)?.name || share.granteeId.slice(0, 8);
    }
    return share.granteeRole;
  };

  return (
    <Page
      eyebrow="Private line"
      title={isCeo ? 'Talk to the CEO' : 'Talk to the Manager'}
      subtitle={
        leader
          ? `Private between you and ${leader.name}. Nobody else reads it unless you share it — and you can revoke a share at any time.`
          : `Private between you and the ${isCeo ? 'CEO' : 'Manager'}.`
      }
      actions={
        <a className="btn btn-ghost" href={isCeo ? '/ceo' : '/manager'}>
          Open {isCeo ? 'CEO' : 'Manager'} page
        </a>
      }
    >
      <div className="talk-layout">
        <Card
          title={`You ↔ ${leader?.name || (isCeo ? 'CEO' : 'Manager')}`}
          subtitle="Short, direct exchanges. The leader answers on the next cycle."
        >
          <div className="talk-banner">
            <Badge tone="good">Private</Badge>
            <span>Only you and {leader?.name || `the ${isCeo ? 'CEO' : 'Manager'}`} can read this line.</span>
          </div>
          <State loading={thread.loading} error={thread.error} onRetry={thread.reload}>
            <div className="thread">
              {messages.length ? (
                messages.map((message) => <Message key={message.id} message={message} />)
              ) : (
                <div className="empty">Nothing said yet. Write the first message.</div>
              )}
            </div>
            <div className="composer">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`Write privately to the ${isCeo ? 'CEO' : 'Manager'}…`}
              />
              <button type="button" className="btn" onClick={send} disabled={busy || !draft.trim()}>
                {busy ? 'Sending…' : 'Send'}
              </button>
            </div>
            <Notice tone="bad">{error}</Notice>
          </State>
        </Card>

        <div>
          <Card
            title="Sharing"
            subtitle="Private by default. Grant read-only first, promote to read + write if needed; revoking stops future access."
          >
            {shares.length ? (
              <div>
                {shares.map((share) => (
                  <div className="share-row" key={share.id}>
                    <span>
                      <strong>{personForShare(share)}</strong>{' '}
                      <Badge tone={share.level === 'write' ? 'warn' : 'neutral'}>
                        {share.level === 'write' ? 'Read + write' : 'Read only'}
                      </Badge>
                      {share.grantedBy && share.grantedBy !== 'owner' ? (
                        <small className="soft"> · shared by {share.grantedBy}</small>
                      ) : null}
                    </span>
                    <span className="row-actions" style={{ margin: 0 }}>
                      {share.level !== 'write' ? (
                        <button
                          type="button"
                          className="btn btn-quiet btn-sm"
                          onClick={() => promote(share)}
                          disabled={shareBusy === share.id}
                        >
                          Allow replies
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => revoke(share)}
                        disabled={shareBusy === share.id}
                      >
                        Revoke
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="soft" style={{ fontSize: 12.5, marginBottom: 12 }}>
                Not shared with anyone. This line stays between you and {leader?.name || `the ${isCeo ? 'CEO' : 'Manager'}`}.
              </p>
            )}

            <hr className="divider" />
            <div className="form-grid">
              <Field label="Share with" hint="A role, or pick a person below.">
                <select
                  value={shareDraft.granteeRole}
                  onChange={(e) => setShareDraft({ ...shareDraft, granteeRole: e.target.value, granteeName: '' })}
                >
                  <option value="manager">Manager</option>
                  <option value="ceo">CEO</option>
                  <option value="submanager">Team leads</option>
                  <option value="agent">Agents (all)</option>
                  <option value="all">Everyone</option>
                </select>
              </Field>
              <Field label="Or one person (optional)">
                <input
                  list="talk-people"
                  value={shareDraft.granteeName}
                  onChange={(e) => setShareDraft({ ...shareDraft, granteeName: e.target.value })}
                  placeholder="Type a name…"
                />
              </Field>
              <Field label="Access">
                <select
                  value={shareDraft.level}
                  onChange={(e) => setShareDraft({ ...shareDraft, level: e.target.value })}
                >
                  <option value="read">Read only</option>
                  <option value="write">Read + write</option>
                </select>
              </Field>
            </div>
            <datalist id="talk-people">
              {agentNames.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <div className="row-actions">
              <button type="button" className="btn btn-sm" onClick={grant} disabled={shareBusy === 'grant'}>
                {shareBusy === 'grant' ? 'Sharing…' : 'Share thread'}
              </button>
            </div>
            <p className="soft" style={{ fontSize: 12, marginTop: 10 }}>
              Sharing exposes the whole history so far. The leader may pass it on to someone else, and that is logged in
              your Inbox. Revoking stops access from then on; it never deletes what was read.
            </p>
          </Card>

          <Card title="How this differs from the group" subtitle="CEO ↔ Manager stays a two-way record you can read.">
            <p className="soft" style={{ fontSize: 12.5 }}>
              A private exchange never appears in the CEO ↔ Manager thread. That thread only shows a one-line
              “Private exchange with owner” marker so the group record stays honest without revealing content.
            </p>
          </Card>
        </div>
      </div>
    </Page>
  );
}
