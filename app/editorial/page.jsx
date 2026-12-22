'use client';

import { useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Page, Stat, State, StatusBadge, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

const API_BASE = (process.env.NEXT_PUBLIC_AGENT_API_URL || 'http://127.0.0.1:4000').replace(/\/$/, '');

const FILTERS = [
  { key: 'all', label: 'All drafts' },
  { key: 'published', label: 'Published' },
  { key: 'held', label: 'Held by gate' },
  { key: 'draft', label: 'Drafts' },
];

function coverUrl(value) {
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/')) return `${API_BASE}${value}`;
  return value;
}

export default function EditorialPage() {
  const editorial = useApi(() => company.editorial(), []);
  const [filter, setFilter] = useState('all');

  const drafts = editorial.data?.drafts || [];
  const research = editorial.data?.research || { total: 0, pending: 0, approved: 0, published: 0 };
  const policy = editorial.data?.policy || {};

  const visible = useMemo(
    () => (filter === 'all' ? drafts : drafts.filter((draft) => draft.status === filter)),
    [drafts, filter],
  );

  const published = drafts.filter((draft) => draft.status === 'published');
  const held = drafts.filter((draft) => draft.status === 'held');
  const avgScore = published.length
    ? Math.round(published.reduce((sum, draft) => sum + Number(draft.seoScore || 0), 0) / published.length)
    : 0;

  return (
    <Shell pathname="/editorial">
      <Page
        eyebrow="Editorial firewall"
        title="Editorial board"
        subtitle="Every blog that ships has an approved research brief, Manager sign-off, full SEO metadata, a cover image with alt text, and a passing audit."
        actions={
          <>
            <a className="btn btn-ghost" href="/research">
              Research team
            </a>
            <button type="button" className="btn btn-quiet" onClick={editorial.reload}>
              Refresh
            </button>
          </>
        }
      >
        <RangeStatsBar sections={['research','blogs']} />
        <div className="grid grid-4 ops-stats">
          <Stat label="Published blogs" value={published.length} note={`avg SEO ${avgScore}/100`} tone="good" />
          <Stat label="Held by gate" value={held.length} note={`min score ${policy.minSeoScore || 75}`} tone={held.length ? 'warn' : undefined} />
          <Stat label="Research approved" value={research.approved} note={`${research.pending || 0} pending approval`} />
          <Stat
            label="Auto-publish blogs"
            value={policy.autoPublishBlogs === false ? 'Paused' : 'On'}
            note={`autonomy: ${policy.autonomyLevel || 'full'}`}
          />
        </div>

        <Card
          title="Content policy"
          subtitle="These limits are enforced by the server's publish gate; changing them does not bypass the audit."
        >
          <div className="ops-policy">
            <div>
              <span>Minimum SEO score</span>
              <strong>{policy.minSeoScore || 75}/100</strong>
            </div>
            <div>
              <span>Manager research approvals / cycle</span>
              <strong>{policy.researchDailyQuota || 4}</strong>
            </div>
            <div>
              <span>Hiring limit / month</span>
              <strong>{policy.maxHiresPerMonth ?? 2}</strong>
            </div>
            <div>
              <span>Research queue</span>
              <strong>
                <a href="/research">{research.total || 0} briefs</a>
              </strong>
            </div>
          </div>
        </Card>

        <Card
          title="Blog drafts & published posts"
          subtitle="Held drafts show exactly which check failed so the team can fix and resubmit."
        >
          <div className="pill-toggle" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
            {FILTERS.map((entry) => (
              <button
                key={entry.key}
                type="button"
                className={filter === entry.key ? 'is-active' : ''}
                onClick={() => setFilter(entry.key)}
              >
                {entry.label}
                {entry.key === 'held' && held.length ? ` (${held.length})` : ''}
              </button>
            ))}
          </div>

          <State loading={editorial.loading} error={editorial.error} onRetry={editorial.reload}>
            {visible.length ? (
              <div className="ops-list">
                {visible.map((draft) => {
                  const image = coverUrl(draft.coverImage);
                  return (
                    <article key={draft.id} className="ops-item ops-draft">
                      {image ? (
                        <div className="ops-cover">
                          <img src={image} alt={draft.imageAlt || draft.title} loading="lazy" />
                        </div>
                      ) : (
                        <div className="ops-cover ops-cover--empty">
                          <span>No cover</span>
                        </div>
                      )}
                      <div className="ops-draft-body">
                        <div className="ops-item-head">
                          <div>
                            <strong>{draft.title}</strong>
                            <div className="ops-meta">
                              <StatusBadge status={draft.status} />
                              <Badge tone={draft.seoScore >= 75 ? 'good' : 'warn'}>SEO {draft.seoScore}/100</Badge>
                              {draft.category ? <Badge tone="neutral">{draft.category}</Badge> : null}
                              <span className="soft ops-time">{relativeTime(draft.createdAt)}</span>
                            </div>
                          </div>
                        </div>

                        {draft.excerpt ? <p className="ops-summary">{draft.excerpt}</p> : null}

                        {draft.seoIssues?.length ? (
                          <ul className="ops-issues">
                            {draft.seoIssues.map((issue) => (
                              <li key={issue}>{issue}</li>
                            ))}
                          </ul>
                        ) : null}

                        <div className="ops-kv">
                          {draft.metaTitle ? (
                            <span>
                              <em>Meta title</em> {draft.metaTitle}
                            </span>
                          ) : null}
                          {draft.metaDescription ? (
                            <span>
                              <em>Meta description</em> {draft.metaDescription}
                            </span>
                          ) : null}
                          {draft.slug ? (
                            <span>
                              <em>Slug</em> /{draft.slug}
                            </span>
                          ) : null}
                          {draft.imageAlt ? (
                            <span>
                              <em>Image alt</em> {draft.imageAlt}
                            </span>
                          ) : null}
                          {draft.managerApprovedBy ? (
                            <span>
                              <em>Manager sign-off</em> {draft.managerApprovedBy}
                            </span>
                          ) : null}
                          {draft.researchId ? (
                            <span>
                              <em>Research brief</em> {draft.researchId.slice(0, 8)}
                            </span>
                          ) : null}
                        </div>

                        {draft.keywords?.length ? (
                          <div className="ops-tags">
                            {draft.keywords.map((keyword) => (
                              <Badge key={keyword} tone="neutral">
                                {keyword}
                              </Badge>
                            ))}
                          </div>
                        ) : null}

                        {draft.publishedUrl ? (
                          <p className="ops-note">
                            <strong>Live:</strong>{' '}
                            <a href={draft.publishedUrl} target="_blank" rel="noreferrer">
                              {draft.publishedUrl}
                            </a>
                          </p>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty">
                {drafts.length
                  ? 'No drafts in this view.'
                  : 'No blogs yet. The research team will gather topics and the Manager will approve the strongest briefs.'}
              </div>
            )}
          </State>
        </Card>
      </Page>
    </Shell>
  );
}
