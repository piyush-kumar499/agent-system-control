'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Card, Field, Notice, Page, State, relativeTime, useApi } from '@/components/Ui';
import CheckReport, { applyCheckProgress } from '@/components/CheckReport';
import { company, streamThread } from '@/lib/api';

function ActionList({ actions }) {
  if (!actions?.length) return null;
  return (
    <ul className="msg-actions">
      {actions.map((action, index) => (
        <li key={`${action.action || 'action'}-${index}`} className={action.ok ? '' : 'is-bad'}>
          {action.summary}
        </li>
      ))}
    </ul>
  );
}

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
        {message.meta?.followUp ? <Badge tone="good">Automatic follow-up</Badge> : null}
        {message.meta?.interim ? <Badge tone="warn">Still working</Badge> : null}
        <span>· {relativeTime(message.createdAt)}</span>
      </div>
      <div className="msg-body">
        <span className="msg-text">{message.body}</span>
        <ActionList actions={message.meta?.actions} />
        <CheckReport checks={message.meta?.checks} />
      </div>
    </div>
  );
}

function LiveMessage({ role, leaderName, live }) {
  const hasText = Boolean(live.text);
  return (
    <div className={`msg msg--${role} msg--live`} aria-live="polite">
      <div className="msg-head">
        <strong>{leaderName || (role === 'ceo' ? 'CEO' : role === 'submanager' ? 'Sub-manager' : 'Manager')}</strong>
        <span>→ you</span>
        <span>· now</span>
      </div>
      <div className="msg-body">
        {hasText ? (
          <span className="msg-text stream-caret">{live.text}</span>
        ) : (
          <span className="thinking" role="status">
            <span className="typing" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {live.status || 'Haan, check ho raha hai…'}
          </span>
        )}
        {hasText && live.status ? <small className="soft stream-status">{live.status}</small> : null}
        <CheckReport checks={live.checks} />
        <ActionList actions={live.actions} />
      </div>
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
  const [live, setLive] = useState(null);
  const [extra, setExtra] = useState([]);
  const [shareDraft, setShareDraft] = useState({ granteeRole: 'manager', granteeName: '', level: 'read' });
  const [shareBusy, setShareBusy] = useState('');
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const busyRef = useRef(false);
  const threadReloadRef = useRef(null);
  const inputRef = useRef(null);

  const leader = thread.data?.leader;
  const shares = thread.data?.shares || [];
  const messages = thread.data?.messages || [];
  const allMessages = [...messages, ...extra];
  const agentNames = useMemo(
    () => (people.data || []).filter((p) => p.role !== 'ceo' && p.role !== 'manager').map((p) => p.name),
    [people.data],
  );

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  threadReloadRef.current = thread.reload;

  // Pick up automatic follow-ups when a check finishes after the stream closed.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden && !busyRef.current) threadReloadRef.current?.();
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, extra.length, live?.text, live?.status, live?.checks]);

  const send = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    setDraft('');
    setExtra([]);
    setLive({ status: 'Haan, check ho raha hai…', text: '', actions: [], checks: null });
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamThread(kind, text, {
        signal: controller.signal,
        onEvent: (event) => {
          if (event.type === 'accepted' && event.message) {
            setExtra((prev) => [...prev, event.message]);
          } else if (event.type === 'ack') {
            setLive((prev) => ({ ...(prev || { text: '', actions: [] }), status: event.text || 'Haan, check ho raha hai…' }));
          } else if (event.type === 'status') {
            setLive((prev) => ({ ...(prev || { text: '', actions: [] }), status: event.text }));
          } else if (event.type === 'check') {
            const label =
              event.phase === 'start'
                ? `Checking ${event.index}/${event.total}: ${event.check?.title || '…'}`
                : `Checked ${event.index}/${event.total}: ${event.check?.title || ''}`;
            setLive((prev) => ({
              ...(prev || { text: '', actions: [] }),
              status: label,
              checks: applyCheckProgress(prev?.checks, event),
            }));
          } else if (event.type === 'delta') {
            setLive((prev) => ({
              ...(prev || { actions: [] }),
              status: null,
              text: `${prev?.text || ''}${event.text || ''}`,
            }));
          } else if (event.type === 'action' && event.result) {
            setLive((prev) => ({
              ...(prev || { text: '', status: null }),
              actions: [...(prev?.actions || []), event.result],
            }));
          } else if (event.type === 'message' && event.message) {
            setExtra((prev) => [...prev, event.message]);
            // Interim ack ("Haan, check ho raha hai...") keeps the loading
            // effect running until the final verified answer arrives.
            if (!event.interim && !event.message.meta?.interim) setLive(null);
            else setLive((prev) => ({ ...(prev || { text: '', actions: [] }), status: 'Check kar raha hoon…' }));
          } else if (event.type === 'error') {
            setError(event.message || 'The reply did not come through.');
          }
        },
      });
    } catch (err) {
      if (err?.name !== 'AbortError') setError(err.message);
    } finally {
      setBusy(false);
      abortRef.current = null;
      setLive(null);
      try {
        await thread.reload();
        setExtra([]);
      } catch {
        // Keep the messages we already streamed if the refresh fails.
      }
    }
  };

  const stop = () => {
    abortRef.current?.abort();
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

  const suggestions = [
    "What's the status of all work right now?",
    'How many blogs are published and which are held by SEO?',
    'What did we spend this month and who spent the most?',
    'Which agents are paused or failing, and why?',
    'Check functionality of the whole system',
  ];

  return (
    <Page
      eyebrow="Private line"
      title={isCeo ? 'Talk to the CEO' : role === 'submanager' ? 'Talk to the Sub-manager' : 'Talk to the Manager'}
      subtitle={
        leader
          ? `Private between you and ${leader.name}. Replies arrive live in plain language; the leader reads the live database and can make safe changes for you.`
          : `Private between you and the ${isCeo ? 'CEO' : 'Manager'}.`
      }
      actions={
        <>
          <a className="btn btn-ghost" href="/reports">
            Daily report
          </a>
          <a className="btn btn-ghost" href={isCeo ? '/ceo' : '/manager'}>
            Open {isCeo ? 'CEO' : 'Manager'} page
          </a>
        </>
      }
    >
      <div className="talk-layout">
        <Card
          title={`You ↔ ${leader?.name || (isCeo ? 'CEO' : 'Manager')}`}
          subtitle="Ask anything, or tell the leader what to change. The reply streams in as it is written."
        >
          <div className="talk-banner">
            <Badge tone="good">Private</Badge>
            <span>Only you and {leader?.name || `the ${isCeo ? 'CEO' : 'Manager'}`} can read this line.</span>
          </div>
          <State loading={thread.loading} error={thread.error} onRetry={thread.reload}>
            <div className="thread" ref={scrollRef} aria-live="polite">
              {allMessages.map((message) => (
                <Message key={message.id} message={message} />
              ))}
              {live ? <LiveMessage role={role} leaderName={leader?.name} live={live} /> : null}
              {!allMessages.length && !live ? (
                <div className="empty">Nothing said yet. Write the first message.</div>
              ) : null}
            </div>
            <div className="composer">
              <textarea
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder={`Write privately to the ${isCeo ? 'CEO' : 'Manager'}…`}
                disabled={busy}
              />
              {busy ? (
                <button type="button" className="btn btn-ghost" onClick={stop}>
                  Stop
                </button>
              ) : null}
              <button type="button" className="btn" onClick={send} disabled={busy || !draft.trim()}>
                {busy ? 'Thinking…' : 'Send'}
              </button>
            </div>
            <div className="talk-suggestions" aria-label="Suggested questions">
              {suggestions.map((text) => (
                <button
                  key={text}
                  type="button"
                  className="talk-chip"
                  disabled={busy}
                  onClick={() => {
                    setDraft(text);
                    inputRef.current?.focus();
                  }}
                >
                  {text}
                </button>
              ))}
            </div>
            <p className="soft composer-hint">Enter sends · Shift + Enter adds a new line</p>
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

          <Card title="What the leader can change" subtitle="Safe changes happen right from this chat.">
            <ul className="listing">
              <li>
                <span className="listing-main">
                  <strong>Settings</strong>
                  <small>SEO score floor, research quota, autonomy, auto-publish and task window.</small>
                </span>
                <Badge tone="good">Allowed</Badge>
              </li>
              <li>
                <span className="listing-main">
                  <strong>Live database</strong>
                  <small>Reads agents, teams, tasks, blogs, courses, research, images, providers, spend, alerts and comms directly, so answers use real names and numbers.</small>
                </span>
                <Badge tone="good">Allowed</Badge>
              </li>
              <li>
                <span className="listing-main">
                  <strong>Pages</strong>
                  <small>Dashboard, editorial, research, teams, activity, reports and more.</small>
                </span>
                <Badge tone="good">Allowed</Badge>
              </li>
              <li>
                <span className="listing-main">
                  <strong>Work</strong>
                  <small>Run a cycle or research scan, approve research, assign or publish drafts.</small>
                </span>
                <Badge tone="good">Allowed</Badge>
              </li>
              <li>
                <span className="listing-main">
                  <strong>Money, keys, deletion, emergency stop</strong>
                  <small>These always stay with you and are never done from chat.</small>
                </span>
                <Badge tone="warn">Owner only</Badge>
              </li>
            </ul>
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
