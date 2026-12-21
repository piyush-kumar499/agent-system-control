'use client';

import { useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Notice, Page, State, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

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

export default function CommsPage() {
  const channel = useApi(() => company.comms({ limit: 150 }), []);
  const [feedSource, setFeedSource] = useState('');
  const feed = useApi(() => company.commsFeed({ limit: 100, source: feedSource }), [feedSource]);
  const [body, setBody] = useState('');
  const [asId, setAsId] = useState('');
  const [posting, setPosting] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const channelReload = channel.reload;
  const feedReload = feed.reload;
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        channelReload();
        feedReload();
      }
    }, 10_000);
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
    try {
      const result = await company.postComm({ body: text, ...(asId ? { authorId: asId } : {}) });
      const routed = (result.message?.mentions || []).filter((m) => m.agentId && m.taskId);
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
      setBody('');
      await Promise.all([channel.reload(), feed.reload()]);
    } catch (err) {
      setError(err?.message || 'Could not post the message.');
    } finally {
      setPosting(false);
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
            subtitle="Everyone sees every message. Mention @username to route an instruction task to that agent and notify them."
          >
            <State loading={channel.loading} error={channel.error} onRetry={channel.reload}>
              {messages.length ? (
                <div className="comm-stream" aria-live="polite">
                  {messages.map((message) => (
                    <article
                      key={message.id}
                      className={'comm-msg' + (message.authorRole === 'owner' ? ' comm-msg--owner' : '')}
                    >
                      <header className="comm-head">
                        <strong>{message.authorName || 'Owner'}</strong>
                        <Badge tone={roleTone(message.authorRole)}>{message.authorRole || 'owner'}</Badge>
                        <span className="soft comm-time">{relativeTime(message.createdAt)}</span>
                      </header>
                      <p className="comm-body">{renderBody(message.body)}</p>
                      {message.mentions?.length ? (
                        <div className="comm-mentions">
                          {message.mentions.map((mention, index) => (
                            <span className="comm-mention-pill" key={(mention.agentId || mention.username || index) + '-' + index}>
                              <Badge tone={mention.taskId ? 'good' : 'warn'}>
                                @{mention.username || 'unknown'}
                                {mention.name && mention.name !== mention.username ? ' · ' + mention.name : ''}
                              </Badge>
                              {mention.taskId ? (
                                <span className="comm-task-ref">task queued</span>
                              ) : (
                                <span className="comm-task-ref soft">not an agent</span>
                              )}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </article>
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
                  placeholder="Write to the whole company or mention an agent, e.g. @maya_writes please review the latest draft..."
                  maxLength={4000}
                  rows={3}
                />
                {mentions.length ? (
                  <div className="comm-preview">
                    {mentions.map((entry) => (
                      <Badge key={entry.handle} tone={entry.agent ? 'good' : 'warn'}>
                        @{entry.handle}
                        {entry.agent ? ' → ' + entry.agent.name + ' (instruction task)' : ' — no agent with that username'}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                <div className="composer-hint soft">
                  Mentions store the agent id, not the handle, so renaming an agent never breaks a task. Each mention creates an instruction task and an in-app notification.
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
