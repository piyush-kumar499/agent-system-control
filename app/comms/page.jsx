'use client';

import { useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Notice, Page, State, relativeTime, useApi } from '@/components/Ui';
import CheckReport, { applyCheckProgress } from '@/components/CheckReport';
import { company, streamComm } from '@/lib/api';

const SOURCES = [
  { key: '', label: 'Everything' },
  { key: 'comm', label: 'Channel' },
  { key: 'task', label: 'Task briefs' },
  { key: 'review', label: 'Review notes' },
  { key: 'directive', label: 'Directives' },
  { key: 'leader', label: 'Leader threads' },
  { key: 'blog-ops', label: 'Blog ops' },
];

const SOURCE_TONE = {
  comm: 'good',
  task: 'neutral',
  review: 'warn',
  directive: 'warn',
  leader: 'neutral',
  'blog-ops': 'bad',
};

const HANDLE_RE = /@[a-zA-Z][a-zA-Z0-9_]{2,23}/g;

function escapeRx(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderBody(body) {
  const parts = String(body || '').split(/(@[a-zA-Z][a-zA-Z0-9_]{2,23})/g);
  return parts.map((part, index) =>
    /^@[a-zA-Z][a-zA-Z0-9_]{2,23}$/.test(part) ? (
      <mark key={index} className="comm-handle">
        {part}
      </mark>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

function roleTone(role) {
  const key = String(role || '').toLowerCase();
  if (key === 'owner') return 'good';
  if (key === 'ceo' || key === 'manager') return 'warn';
  if (key === 'agent' || key === 'submanager') return 'neutral';
  return 'neutral';
}

function sourceLabel(key) {
  return SOURCES.find((entry) => entry.key === key)?.label || key;
}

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

function LiveLeader({ role, state }) {
  const hasText = Boolean(state.text);
  return (
    <article className={`comm-msg comm-msg--live comm-msg--${role}`} aria-live="polite">
      <header className="comm-head">
        <strong>{state.name || (role === 'ceo' ? 'CEO' : 'Manager')}</strong>
        <Badge tone={roleTone(role)}>{role}</Badge>
        <Badge tone="warn">live</Badge>
        <span className="soft comm-time">now</span>
      </header>
      <div className="comm-body">
        {hasText ? (
          <span className="stream-caret">{state.text}</span>
        ) : (
          <span className="thinking" role="status">
            <span className="typing" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {state.status || 'Working…'}
          </span>
        )}
      </div>
      {hasText && state.status ? <small className="soft stream-status">{state.status}</small> : null}
      <CheckReport checks={state.checks} />
      <ActionList actions={state.actions} />
    </article>
  );
}

export default function CommsPage() {
  const channel = useApi(() => company.comms({ limit: 150 }), []);
  const [feedSource, setFeedSource] = useState('');
  const feed = useApi(() => company.commsFeed({ limit: 100, source: feedSource }), [feedSource]);
  const [body, setBody] = useState('');
  const [asId, setAsId] = useState('');
  const [posting, setPosting] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [extra, setExtra] = useState([]);
  const [live, setLive] = useState({});

  const channelReload = channel.reload;
  const feedReload = feed.reload;

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        channelReload();
        feedReload();
      }
    }, 4000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const agents = channel.data?.agents || [];
  const messages = channel.data?.messages || [];
  const directory = useMemo(() => agents || [], [agents]);

  const mentions = useMemo(() => {
    const handles = [];
    let match;
    HANDLE_RE.lastIndex = 0;
    while ((match = HANDLE_RE.exec(body))) {
      const handle = match[0].slice(1).toLowerCase();
      if (!handles.includes(handle)) handles.push(handle);
    }
    return handles.map((handle) => {
      const agent = directory.find((row) => String(row.username || '').toLowerCase() === handle);
      return { handle, agent };
    });
  }, [body, directory]);

  const leaderTargetsPreview = useMemo(() => {
    if (asId || !body.trim()) return [];
    const candidates = directory.filter(
      (row) => ['ceo', 'manager'].includes(row.role) && (row.status || 'active') === 'active',
    );
    if (!candidates.length) return [];
    const lower = body.toLowerCase();
    const hits = [];
    for (const agent of candidates) {
      const username = String(agent.username || '').toLowerCase();
      const roleHit = new RegExp(`\\b${agent.role}\\b`, 'i').test(body);
      const handleHit = Boolean(username) && lower.includes('@' + username);
      const name = String(agent.name || '').toLowerCase();
      const nameWords = name.split(/\s+/).filter((word) => word.length >= 3);
      const nameHit =
        Boolean(name) && (lower.includes(name) || nameWords.some((word) => new RegExp(`\\b${escapeRx(word)}\\b`, 'i').test(body)));
      if (roleHit || handleHit || nameHit) hits.push(agent);
    }
    if (hits.length) {
      return [...new Map(hits.map((row) => [row.id, row])).values()];
    }
    const checkIntent =
      /\b(check|verify|test|audit|validate|diagnose|inspect|make sure|ensure|see if|find out if)\b/i.test(body) &&
      /\b(functionality|functional|features?|system|app|platform|server|api|backend|frontend|database|everything|all|company|health|status|works?|working|pipeline|worker|services?)\b/i.test(
        body,
      );
    const mentionsOther = mentions.some((entry) => entry.agent && !['ceo', 'manager'].includes(entry.agent.role));
    if (checkIntent && !mentionsOther) {
      const primary = candidates.find((row) => row.role === 'ceo') || candidates.find((row) => row.role === 'manager');
      if (primary) return [primary];
    }
    return [];
  }, [asId, body, directory, mentions]);

  const allMessages = useMemo(() => {
    const map = new Map();
    for (const message of messages) if (message?.id) map.set(message.id, message);
    for (const message of extra) if (message?.id) map.set(message.id, message);
    return [...map.values()].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  }, [messages, extra]);

  const appendExtra = (message) => {
    if (!message?.id) return;
    setExtra((prev) => {
      if (prev.some((entry) => entry.id === message.id)) return prev;
      return [...prev, message];
    });
  };

  const updateLive = (role, updater) => {
    const key = role || 'ceo';
    setLive((prev) => {
      const current = prev[key] || { name: '', status: 'Working…', text: '', actions: [], checks: null };
      const next = updater(current);
      if (!next) {
        const { [key]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [key]: next };
    });
  };

  const refreshAll = () => {
    channel.reload();
    feed.reload();
  };

  const post = async (event) => {
    event.preventDefault();
    const text = body.trim();
    if (!text) {
      setError('Write a message first.');
      setNotice('');
      return;
    }
    setPosting(true);
    setError('');
    setNotice('');
    setExtra([]);
    setLive({});
    let liveNames = [];
    let liveChecks = null;
    try {
      const result = await streamComm(
        { body: text, ...(asId ? { authorId: asId } : {}) },
        {
          onEvent: (ev) => {
            if (ev.type === 'accepted' && ev.message) {
              appendExtra(ev.message);
            } else if (ev.type === 'leader') {
              const role = ev.role || 'ceo';
              const name = ev.leader?.name || (role === 'ceo' ? 'CEO' : 'Manager');
              if (!liveNames.includes(name)) liveNames = [...liveNames, name];
              updateLive(role, () => ({
                name,
                status: 'Working…',
                text: '',
                actions: [],
                checks: null,
              }));
            } else if (ev.type === 'status') {
              updateLive(ev.role, (prev) => ({ ...prev, status: ev.text }));
            } else if (ev.type === 'check') {
              const role = ev.role || 'ceo';
              const label =
                ev.phase === 'start'
                  ? `Checking ${ev.index}/${ev.total}: ${ev.check?.title || '…'}`
                  : `Checked ${ev.index}/${ev.total}: ${ev.check?.title || ''}`;
              updateLive(role, (prev) => ({
                ...prev,
                status: label,
                checks: applyCheckProgress(prev.checks, ev),
              }));
            } else if (ev.type === 'delta') {
              updateLive(ev.role, (prev) => ({
                ...prev,
                status: null,
                text: `${prev.text || ''}${ev.text || ''}`,
              }));
            } else if (ev.type === 'action' && ev.result) {
              updateLive(ev.role, (prev) => ({
                ...prev,
                actions: [...(prev.actions || []), ev.result],
              }));
            } else if (ev.type === 'message' && ev.message) {
              appendExtra(ev.message);
              if (ev.interim) {
                updateLive(ev.role, (prev) => ({
                  ...prev,
                  status: 'Still running the server checks…',
                }));
              } else {
                if (ev.checks) liveChecks = ev.checks;
                updateLive(ev.role, () => null);
              }
            } else if (ev.type === 'error') {
              setError(ev.message || 'The channel reply did not come through.');
              if (ev.role) updateLive(ev.role, () => null);
            }
          },
        },
      );
      if (!result.streamed) {
        const routed = (result.data?.message?.mentions || []).filter((m) => m.agentId && m.taskId);
        setNotice(
          routed.length
            ? 'Posted. ' +
                routed.length +
                ' agent' +
                (routed.length === 1 ? '' : 's') +
                ' mentioned and queued: ' +
                routed.map((m) => m.name || m.username).join(', ') +
                '.'
            : 'Posted to the company channel.',
        );
      } else if (liveChecks) {
        setNotice(
          `Posted. ${liveNames.length ? liveNames.join(' and ') + ' answered' : 'The leader answered'} live with ${liveChecks.summary?.total || 0} verified server checks.`,
        );
      } else {
        setNotice(
          `Posted. ${liveNames.length ? liveNames.join(' and ') + ' answered' : 'The leader answered'} live in the channel.`,
        );
      }
      setBody('');
    } catch (err) {
      if (err?.name !== 'AbortError') setError(err?.message || 'Could not post the message.');
    } finally {
      setPosting(false);
      setLive({});
      try {
        await Promise.all([channel.reload(), feed.reload()]);
      } catch {
        // The message and any follow-up are still persisted; polling will pick them up.
      }
      setExtra([]);
    }
  };

  return (
    <Shell pathname="/comms">
      <Page
        eyebrow="Talk"
        title="Company comms"
        subtitle="One global channel for the owner, CEO, manager and every agent, alongside a unified feed of task briefs, reviews, directives, leader threads and blog-ops events."
        actions={
          <button type="button" className="btn btn-quiet" onClick={refreshAll} disabled={channel.loading || feed.loading}>
            Refresh
          </button>
        }
      >
        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <div className="comms-layout">
          <Card
            title="Global channel"
            subtitle="Everyone sees every message. Mention @username to route an instruction task to an agent and notify them."
          >
            <State loading={channel.loading} error={channel.error} onRetry={channel.reload}>
              {allMessages.length || Object.keys(live).length ? (
                <div className="comm-stream" aria-live="polite">
                  {allMessages.map((message) => (
                    <article
                      key={message.id}
                      className={'comm-msg' + (message.authorRole === 'owner' ? ' comm-msg--owner' : '')}
                    >
                      <header className="comm-head">
                        <strong>{message.authorName || 'Owner'}</strong>
                        <Badge tone={roleTone(message.authorRole)}>{message.authorRole || 'owner'}</Badge>
                        {message.meta?.followUp ? <Badge tone="good">Automatic follow-up</Badge> : null}
                        {message.meta?.interim ? <Badge tone="warn">Still working</Badge> : null}
                        <span className="soft comm-time">{relativeTime(message.createdAt)}</span>
                      </header>
                      <p className="comm-body">{renderBody(message.body)}</p>
                      {message.meta?.actions?.length ? <ActionList actions={message.meta.actions} /> : null}
                      <CheckReport checks={message.meta?.checks} />
                      {message.mentions?.length ? (
                        <div className="comm-mentions">
                          {message.mentions.map((mention, index) => {
                            const isLeaderMention =
                              mention.leader || ['ceo', 'manager'].includes(mention.role);
                            return (
                              <span
                                className="comm-mention-pill"
                                key={(mention.agentId || mention.username || index) + '-' + index}
                              >
                                <Badge tone={mention.taskId ? 'good' : 'warn'}>
                                  @{mention.username || 'unknown'}
                                  {mention.name && mention.name !== mention.username ? ' · ' + mention.name : ''}
                                </Badge>
                                {mention.taskId ? (
                                  <span className="comm-task-ref">task queued</span>
                                ) : isLeaderMention ? (
                                  <span className="comm-task-ref comm-task-ref--leader">leader answers live</span>
                                ) : (
                                  <span className="comm-task-ref soft">not an agent</span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      ) : null}
                    </article>
                  ))}
                  {Object.entries(live).map(([role, state]) => (
                    <LiveLeader key={role} role={role} state={state} />
                  ))}
                </div>
              ) : (
                <div className="empty">No messages in the company channel yet. Start the conversation below.</div>
              )}

              <form className="composer comm-composer" onSubmit={post}>
                <div className="comm-composer-top">
                  <label className="comm-as">
                    <span>Post as</span>
                    <select value={asId} onChange={(event) => setAsId(event.target.value)} aria-label="Post as">
                      <option value="">Owner</option>
                      {agents.map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.name} (@{agent.username}) · {agent.role}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <textarea
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  placeholder="Write to the whole company, address the CEO/Manager for a live answered check, or mention an agent, e.g. @maya_writes please review the latest draft..."
                  maxLength={4000}
                  rows={3}
                />
                {mentions.length || leaderTargetsPreview.length ? (
                  <div className="comm-preview">
                    {mentions.map((entry) => {
                      const isLeader = entry.agent && ['ceo', 'manager'].includes(entry.agent.role);
                      return (
                        <Badge key={entry.handle} tone={entry.agent ? (isLeader ? 'warn' : 'good') : 'warn'}>
                          @{entry.handle}
                          {entry.agent
                            ? isLeader
                              ? ' -> ' + entry.agent.name + ' (leader answers live in the channel)'
                              : ' -> ' + entry.agent.name + ' (instruction task)'
                            : ' — no agent with that username'}
                        </Badge>
                      );
                    })}
                    {leaderTargetsPreview
                      .filter(
                        (agent) =>
                          !mentions.some((entry) => entry.agent && entry.agent.id === agent.id),
                      )
                      .map((agent) => (
                        <Badge key={'leader-' + agent.id} tone="warn">
                          {agent.name || agent.role} ({agent.role}) will answer live in the channel
                        </Badge>
                      ))}
                  </div>
                ) : null}
                <div className="composer-hint soft">
                  Mentions store the agent id, not the handle, so renaming an agent never breaks a task. Addressing the CEO or
                  Manager (role, name or @handle) runs real server checks and posts their verified answer in the channel
                  automatically.
                </div>
                <div className="comm-submit">
                  <button type="submit" className="btn" disabled={posting}>
                    {posting ? 'Posting…' : 'Post to company'}
                  </button>
                </div>
              </form>
            </State>
          </Card>

          <Card
            title="Unified feed"
            subtitle="Every communication surface in one place: the channel, task briefs, review notes, directives, leader threads and blog-ops events."
          >
            <div className="tabs comm-feed-tabs">
              {SOURCES.map((entry) => (
                <button
                  key={entry.key || 'all'}
                  type="button"
                  className={'tab' + (feedSource === entry.key ? ' is-active' : '')}
                  onClick={() => setFeedSource(entry.key)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <State loading={feed.loading} error={feed.error} onRetry={feed.reload}>
              {feed.data?.items?.length ? (
                <div className="feed-list">
                  {feed.data.items.map((item) => (
                    <article className="feed-item" key={item.id}>
                      <header className="feed-head">
                        <Badge tone={SOURCE_TONE[item.source] || 'neutral'}>{sourceLabel(item.source)}</Badge>
                        <strong>{item.actorName || 'Company'}</strong>
                        {item.status ? <Badge tone="neutral">{item.status}</Badge> : null}
                        <span className="soft feed-time">{relativeTime(item.createdAt)}</span>
                      </header>
                      {item.title ? <h3 className="feed-title">{item.title}</h3> : null}
                      {item.body ? <p className="feed-body">{item.body}</p> : null}
                      {item.ref?.agentName ? (
                        <small className="soft">
                          To {item.ref.agentName}
                          {item.ref.agentUsername ? ' (@' + item.ref.agentUsername + ')' : ''}
                        </small>
                      ) : null}
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty">Nothing in this feed filter yet.</div>
              )}
            </State>
          </Card>
        </div>
      </Page>
    </Shell>
  );
}
