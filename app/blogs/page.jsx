'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Notice, Page, State, StatusBadge, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Blogs — every post the company owns, and the only place a leader decides
 * what happens to one.
 *
 * The rule the whole page is built around: a leader never edits a post. A
 * decision here becomes an instruction to the agent who wrote it, and that
 * agent executes against its own Edulari identity. Only when that agent is
 * paused or deleted does the action run as a recorded fallback under the
 * author's identity — and the trail says so.
 *
 * Human-written and admin-written Edulari posts never appear here: the agent
 * API can only see posts its own instructor account authored, so they are not
 * reachable in the first place.
 */

const FILTERS = [
  { key: 'all', label: 'All posts' },
  { key: 'live', label: 'Live' },
  { key: 'draft', label: 'Drafts' },
  { key: 'queued', label: 'Awaiting fix' },
  { key: 'held', label: 'Held by gate' },
  { key: 'deleted', label: 'Deleted' },
];

const ACTION_LABELS = {
  publish: 'Publish',
  unpublish: 'Unpublish',
  update: 'Update',
  delete: 'Delete',
  restore: 'Restore',
};

const ACTION_TONE = {
  publish: 'is-good',
  restore: 'is-good',
  unpublish: 'is-warn',
  update: 'is-warn',
  delete: 'is-danger',
};

function stat(label, value, note, tone) {
  return { label, value, note, tone };
}

export default function BlogsPage() {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  const analysis = useApi(() => company.blogAnalysis(), []);
  const blogs = useApi(
    () => company.blogs({ status: filter, search, sync: filter !== 'deleted' }),
    [filter, search],
  );

  // A search box that fires a request per keystroke would be noisy; debounce it.
  const [searchTerm, setSearchTerm] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchTerm.trim()), 320);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  const posts = blogs.data?.posts || [];
  const counts = blogs.data?.counts || {};

  const stats = useMemo(
    () => [
      stat('Live on Edulari', counts.live || 0, 'confirmed against the site on load', 'good'),
      stat('Awaiting a fix', counts.queued || 0, 'instructions the authors have not applied yet', counts.queued ? 'warn' : undefined),
      stat('Drafts', counts.draft || 0, 'not published yet'),
      stat('Removed', counts.removed || 0, 'deleted here or in Edulari', counts.removed ? 'bad' : undefined),
    ],
    [counts],
  );

  const runAction = useCallback(
    async (post, action, { force = false, patch = null, note = '' } = {}) => {
      setBusy(post.id + action);
      setNotice(null);
      setError(null);
      try {
        const result = await company.blogAction(post.id, {
          action,
          force,
          patch,
          note,
          actorName: 'Owner',
        });
        if (result?.ok) {
          setNotice(result.message || 'Done.');
          blogs.reload();
        } else {
          setError(result?.message || 'That action did not go through.');
        }
        return result;
      } catch (err) {
        setError(err?.message || String(err));
        return null;
      } finally {
        setBusy('');
      }
    },
    [blogs],
  );

  return (
    <Shell pathname="/blogs">
      <Page
        eyebrow="Content"
        title="Blogs"
        subtitle="Every post the agents own. Leaders decide; the agent who wrote the post is the one who changes it, so authorship and accountability stay on record."
        actions={
          <>
            <a className="btn btn-ghost" href="/editorial">
              Editorial board
            </a>
            <button
              type="button"
              className="btn btn-quiet"
              disabled={busy === 'backfill'}
              onClick={async () => {
                setBusy('backfill');
                setError(null);
                try {
                  const r = await company.backfillBlogImages();
                  setNotice(
                    `Old blog images moved to Edulari B2: ${r.migrated || 0} done` +
                      `${r.failed ? `, ${r.failed} failed (will retry)` : ''}` +
                      `, ${r.remaining || 0} still on the agent server.` +
                      `${r.remaining ? ' Press again to continue.' : ' All blogs are independent now.'}`,
                  );
                } catch (e) {
                  setError(String(e?.message || e));
                } finally {
                  setBusy('');
                }
              }}
            >
              {busy === 'backfill' ? 'Moving images…' : 'Move old blog images to B2'}
            </button>
            <button type="button" className="btn btn-quiet" onClick={blogs.reload} disabled={blogs.loading}>
              {blogs.loading ? 'Checking Edulari…' : 'Refresh'}
            </button>
          </>
        }
      >
        <RangeStatsBar sections={['blogs']} />
        <div className="grid grid-4 ops-stats">
          {stats.map((item) => (
            <div key={item.label} className="card stat-card">
              <span className="stat-label">{item.label}</span>
              <strong className={`stat${item.tone ? ` stat--${item.tone}` : ''}`}>{item.value}</strong>
              {item.note ? <span className="stat-note">{item.note}</span> : null}
            </div>
          ))}
        </div>


        {analysis.data?.report ? (
          <Card
            title="Blog Analysis team"
            subtitle={`${analysis.data.members?.length || 0} analysts · published blogs ka analysis · ${analysis.data.report.date}`}
            actions={
              <button type="button" className="btn btn-quiet btn-sm" onClick={async () => { await company.runBlogAnalysis(); analysis.reload(); }}>
                Analyse now
              </button>
            }
          >
            <p className="soft" style={{ fontSize: 13 }}>{analysis.data.report.guidance}</p>
            <div className="ops-policy">
              {(analysis.data.report.categories || []).slice(0, 6).map((row) => (
                <div key={row.category}>
                  <span>{row.category}</span>
                  <strong>{row.published} published · SEO {row.avgSeoScore} · {row.held} held</strong>
                </div>
              ))}
            </div>
            <p className="soft" style={{ fontSize: 12 }}>{analysis.data.report.note}</p>
          </Card>
        ) : null}

        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <Card
          title="Posts"
          subtitle="Refresh reconciles with Edulari first, so a post deleted in the admin shows as removed instead of staying in the live list."
        >
          <div className="blogs-toolbar">
            <div className="pill-toggle">
              {FILTERS.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  className={filter === entry.key ? 'is-active' : ''}
                  onClick={() => setFilter(entry.key)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <input
              className="blogs-search"
              type="search"
              placeholder="Search title or slug"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              aria-label="Search posts"
            />
          </div>

          <State loading={blogs.loading && !posts.length} error={blogs.error} onRetry={blogs.reload}>
            {posts.length ? (
              <div className="blogs-list">
                {posts.map((post) => (
                  <BlogRow
                    key={post.id}
                    post={post}
                    busy={busy}
                    expanded={expanded === post.id}
                    onToggle={() => setExpanded(expanded === post.id ? null : post.id)}
                    onAction={runAction}
                  />
                ))}
              </div>
            ) : (
              <div className="empty">
                {blogs.data
                  ? 'No posts in this view.'
                  : 'Nothing loaded yet.'}
              </div>
            )}
          </State>
        </Card>
      </Page>
    </Shell>
  );
}

function BlogRow({ post, busy, expanded, onToggle, onAction }) {
  const [composing, setComposing] = useState(null);
  const [form, setForm] = useState({ title: '', excerpt: '', content: '', note: '' });

  const isRemoved = post.status === 'removed';
  const isLive = post.status === 'published';

  const begin = (action) => {
    setForm({ title: post.title || '', excerpt: post.excerpt || '', content: '', note: '' });
    setComposing(action);
  };

  const cancel = () => setComposing(null);

  const submit = async () => {
    const action = composing;
    if (!action) return;
    const patch =
      action === 'update'
        ? {
            ...(form.title && form.title !== post.title ? { title: form.title } : {}),
            ...(form.excerpt && form.excerpt !== post.excerpt ? { excerpt: form.excerpt } : {}),
            ...(form.content ? { content: form.content } : {}),
          }
        : null;
    await onAction(post, action, { patch, note: form.note });
    setComposing(null);
  };

  const actions = [];
  if (!isRemoved) {
    if (isLive) {
      actions.push({ action: 'update', label: 'Update' });
      actions.push({ action: 'unpublish', label: 'Unpublish' });
      actions.push({ action: 'delete', label: 'Delete' });
    } else {
      actions.push({ action: 'publish', label: 'Publish' });
      actions.push({ action: 'delete', label: 'Delete' });
    }
  } else {
    actions.push({ action: 'restore', label: 'Restore' });
  }

  return (
    <article className={`blogs-row${expanded ? ' is-open' : ''}`}>
      <div className="blogs-main">
        <div className="blogs-head">
          <div className="blogs-title">
            <strong>{post.title}</strong>
            <div className="blogs-meta">
              <StatusBadge status={post.status} />
              {post.queued ? <Badge tone="warn">Fix requested</Badge> : null}
              {post.authorAvailable ? null : <Badge tone="warn">Author {post.authorStatus}</Badge>}
              {post.removedAt ? <Badge tone="bad">Removed {relativeTime(post.removedAt)}</Badge> : null}
              {post.revision > 0 ? <Badge tone="neutral">v{post.revision + 1}</Badge> : null}
            </div>
          </div>
          <div className="blogs-owner">
            <span className="soft">by</span> <strong>{post.authorName}</strong>
            {post.authorAvailable ? (
              <span className="soft"> · will apply it</span>
            ) : (
              <span className="soft"> · leader fallback</span>
            )}
          </div>
        </div>

        {post.excerpt ? <p className="ops-summary">{post.excerpt}</p> : null}

        <div className="blogs-kv">
          <span>
            <em>Slug</em> /{post.slug}
          </span>
          {post.edulariPostId ? (
            <span>
              <em>Post id</em> {post.edulariPostId}
            </span>
          ) : null}
          {post.category ? (
            <span>
              <em>Category</em> {post.category}
            </span>
          ) : null}
          <span>
            <em>Updated</em> {relativeTime(post.updatedAt)}
          </span>
          {post.lastReviewedAt ? (
            <span>
              <em>Last review</em> {relativeTime(post.lastReviewedAt)}
              {post.lastReviewAction ? ` · ${post.lastReviewAction}` : ''}
            </span>
          ) : null}
          {post.removedReason ? (
            <span>
              <em>Removed because</em> {post.removedReason}
            </span>
          ) : null}
        </div>

        <div className="blogs-actions">
          {actions.map((entry) => (
            <button
              key={entry.action}
              type="button"
              className={`btn btn-sm ${ACTION_TONE[entry.action] === 'is-danger' ? 'btn-danger' : 'btn-ghost'}`}
              disabled={Boolean(busy)}
              onClick={() => begin(entry.action)}
            >
              {ACTION_LABELS[entry.action]}
            </button>
          ))}
          {post.publishedUrl && isLive ? (
            <a className="btn btn-sm btn-quiet" href={post.publishedUrl} target="_blank" rel="noreferrer">
              View live
            </a>
          ) : null}
          <button type="button" className="btn btn-sm btn-quiet" onClick={onToggle}>
            {expanded ? 'Hide trail' : 'History'}
          </button>
          {post.authorAvailable ? null : (
            <span className="blogs-hint">
              The author is not running, so this will run as a recorded fallback under the author&rsquo;s identity.
            </span>
          )}
        </div>

        {composing ? (
          <div className="blogs-compose">
            <p className="blogs-compose-title">
              {ACTION_LABELS[composing]} <strong>{post.title}</strong>
              {post.authorAvailable ? ` — queued for ${post.authorName}` : ' — runs as a recorded fallback'}
            </p>
            {composing === 'update' ? (
              <>
                <label className="field">
                  <span>Title</span>
                  <input
                    value={form.title}
                    onChange={(event) => setForm({ ...form, title: event.target.value })}
                  />
                </label>
                <label className="field">
                  <span>Excerpt</span>
                  <input
                    value={form.excerpt}
                    onChange={(event) => setForm({ ...form, excerpt: event.target.value })}
                  />
                </label>
                <label className="field">
                  <span>New body (leave blank to keep the current text)</span>
                  <textarea
                    rows={6}
                    value={form.content}
                    onChange={(event) => setForm({ ...form, content: event.target.value })}
                  />
                  <small>The slug never changes on an update, so live links keep working.</small>
                </label>
              </>
            ) : null}
            <label className="field">
              <span>Instruction to the author</span>
              <input
                value={form.note}
                placeholder="What should change, and why"
                onChange={(event) => setForm({ ...form, note: event.target.value })}
              />
            </label>
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-sm"
                disabled={Boolean(busy)}
                onClick={submit}
              >
                {busy ? 'Sending…' : post.authorAvailable ? 'Send to author' : 'Apply now'}
              </button>
              {post.authorAvailable ? (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={Boolean(busy)}
                  onClick={async () => {
                    await onAction(post, composing, {
                      force: true,
                      patch:
                        composing === 'update'
                          ? {
                              ...(form.title && form.title !== post.title ? { title: form.title } : {}),
                              ...(form.excerpt && form.excerpt !== post.excerpt ? { excerpt: form.excerpt } : {}),
                              ...(form.content ? { content: form.content } : {}),
                            }
                          : null,
                      note: form.note,
                    });
                    setComposing(null);
                  }}
                >
                  Act now myself
                </button>
              ) : null}
              <button type="button" className="btn btn-sm btn-quiet" onClick={cancel} disabled={Boolean(busy)}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {expanded ? <BlogTrail postId={post.id} /> : null}
    </article>
  );
}

function BlogTrail({ postId }) {
  const trail = useApi(() => company.blogHistory(postId), [postId]);
  const events = trail.data || [];

  return (
    <div className="blogs-trail">
      <State loading={trail.loading} error={trail.error} onRetry={trail.reload}>
        {events.length ? (
          <ol className="blogs-trail-list">
            {events.map((event) => (
              <li key={event.id}>
                <div className="blogs-trail-head">
                  <Badge tone={event.action === 'external-delete' ? 'bad' : 'neutral'}>{event.action}</Badge>
                  <span className="soft">{relativeTime(event.createdAt)}</span>
                </div>
                <div className="blogs-trail-body">
                  {event.actorName ? (
                    <span>
                      {event.actorRole === 'fallback' ? 'Fallback by' : event.actorRole === 'leader' ? 'Decided by' : 'Done by'}{' '}
                      <strong>{event.actorName}</strong>
                    </span>
                  ) : event.actorRole === 'edulari' ? (
                    <span>Changed outside the company in Edulari</span>
                  ) : null}
                  {event.instructedBy && event.instructedBy !== event.actorName ? (
                    <span className="soft"> · instructed by {event.instructedBy}</span>
                  ) : null}
                  {event.note ? <span className="soft"> · {event.note}</span> : null}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <div className="empty">No history recorded for this post yet.</div>
        )}
      </State>
    </div>
  );
}
