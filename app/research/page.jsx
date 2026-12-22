'use client';

import { useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Field, Notice, Page, Stat, State, StatusBadge, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'pending_manager', label: 'Pending approval' },
  { key: 'approved', label: 'Approved' },
  { key: 'published', label: 'Published' },
  { key: 'rejected', label: 'Rejected' },
];

function splitList(value) {
  return String(value || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

export default function ResearchPage() {
  const research = useApi(() => company.research(), []);
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({
    topic: '',
    summary: '',
    sourceUrl: '',
    secondSourceUrl: '',
    category: 'learning',
    keywords: '',
    tags: '',
  });

  const items = research.data?.items || [];
  const counts = research.data?.counts || { total: 0, pending: 0, approved: 0, rejected: 0, published: 0 };

  const visible = useMemo(
    () => (filter === 'all' ? items : items.filter((item) => item.status === filter)),
    [items, filter],
  );

  const runScan = async () => {
    setBusy('scan');
    setMessage(null);
    setError(null);
    try {
      const result = await company.runResearch();
      setMessage(
        `Research team scanned the web and found ${result?.added?.length || 0} new topic(s). They are waiting for Manager confirmation.`,
      );
      await research.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const decide = async (id, decision) => {
    setBusy(`${id}:${decision}`);
    setMessage(null);
    setError(null);
    try {
      await company.decideResearch(
        id,
        decision,
        decision === 'approve'
          ? 'Approved for researched, SEO-friendly blog writing.'
          : 'Declined by manager after editorial review.',
      );
      await research.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const submitManual = async (event) => {
    event.preventDefault();
    if (!form.topic.trim()) return;
    setBusy('submit');
    setMessage(null);
    setError(null);
    try {
      const result = await company.submitResearch({
        topic: form.topic.trim(),
        summary: form.summary.trim(),
        sourceUrl: form.sourceUrl.trim(),
        secondSourceUrl: form.secondSourceUrl.trim(),
        category: form.category.trim() || 'learning',
        keywords: splitList(form.keywords),
        tags: splitList(form.tags),
        requestedBy: 'owner',
      });
      setMessage(
        result?.duplicate
          ? 'A research brief for that topic already exists.'
          : 'Research brief added. It still needs Manager approval before any blog can be written.',
      );
      if (!result?.duplicate) {
        setForm({ topic: '', summary: '', sourceUrl: '', secondSourceUrl: '', category: 'learning', keywords: '', tags: '' });
      }
      await research.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <Shell pathname="/research">
      <Page
        eyebrow="Editorial engine"
        title="Research team"
        subtitle="The research team scans free public sources for trending education and skills topics. Every brief must be approved by the Manager before a writer can touch it."
        actions={
          <>
            <a className="btn btn-ghost" href="/editorial">
              Editorial board
            </a>
            <button type="button" className="btn" onClick={runScan} disabled={busy === 'scan'}>
              {busy === 'scan' ? 'Scanning sources...' : 'Scan trending topics'}
            </button>
          </>
        }
      >
        <RangeStatsBar sections={['research']} />
        <Notice>{message}</Notice>
        <Notice tone="bad">{error}</Notice>

        <div className="grid grid-4 ops-stats">
          <Stat label="Pending approval" value={counts.pending} note="waiting on Manager" tone={counts.pending ? 'warn' : undefined} />
          <Stat label="Approved" value={counts.approved} note="ready for SEO writers" tone="good" />
          <Stat label="Published" value={counts.published} note="researched blogs shipped" />
          <Stat label="Rejected" value={counts.rejected} note={`${counts.total} briefs total`} />
        </div>

        <div className="split ops-layout">
          <div>
            <Card
              title="Research queue"
              subtitle="Sources are captured in the brief so every published blog is traceable and accurate."
              actions={
                <button type="button" className="btn btn-quiet btn-sm" onClick={research.reload}>
                  Refresh
                </button>
              }
            >
              <div className="pill-toggle" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
                {STATUS_FILTERS.map((entry) => (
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

              <State loading={research.loading} error={research.error} onRetry={research.reload}>
                {visible.length ? (
                  <div className="ops-list">
                    {visible.map((item) => (
                      <article key={item.id} className="ops-item">
                        <div className="ops-item-head">
                          <div>
                            <strong>{item.topic}</strong>
                            <div className="ops-meta">
                              <StatusBadge status={item.status} />
                              <Badge tone={item.fitScore >= 75 ? 'good' : item.fitScore >= 60 ? 'warn' : 'bad'}>
                                Fit {item.fitScore}/100
                              </Badge>
                              {item.category ? <Badge tone="neutral">{item.category}</Badge> : null}
                              <span className="soft ops-time">{relativeTime(item.createdAt)}</span>
                            </div>
                          </div>
                          {item.status === 'pending_manager' ? (
                            <div className="row-actions">
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={Boolean(busy)}
                                onClick={() => decide(item.id, 'approve')}
                              >
                                {busy === `${item.id}:approve` ? 'Approving...' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                disabled={Boolean(busy)}
                                onClick={() => decide(item.id, 'reject')}
                              >
                                Reject
                              </button>
                            </div>
                          ) : null}
                        </div>

                        {item.summary ? <p className="ops-summary">{item.summary}</p> : null}

                        <div className="ops-kv">
                          {item.primaryKeyword ? (
                            <span>
                              <em>Primary keyword</em> {item.primaryKeyword}
                            </span>
                          ) : null}
                          {item.audience ? (
                            <span>
                              <em>Audience</em> {item.audience}
                            </span>
                          ) : null}
                          {item.searchIntent ? (
                            <span>
                              <em>Intent</em> {item.searchIntent}
                            </span>
                          ) : null}
                        </div>

                        {item.keywords?.length ? (
                          <div className="ops-tags">
                            {item.keywords.slice(0, 7).map((keyword) => (
                              <Badge key={keyword} tone="neutral">
                                {keyword}
                              </Badge>
                            ))}
                          </div>
                        ) : null}

                        {item.sources?.length ? (
                          <details className="ops-details">
                            <summary>{item.sources.length} source(s) captured</summary>
                            <ul className="ops-sources">
                              {item.sources.map((source, index) => (
                                <li key={`${source.url || index}`}>
                                  <span>{source.title || source.source || 'Source'}</span>
                                  {source.url ? (
                                    <a href={source.url} target="_blank" rel="noreferrer">
                                      Open source
                                    </a>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : item.sourceUrl ? (
                          <a className="ops-source-link" href={item.sourceUrl} target="_blank" rel="noreferrer">
                            Source: {item.source || item.sourceUrl}
                          </a>
                        ) : null}

                        {item.managerNote ? (
                          <p className="ops-note">
                            <strong>Manager:</strong> {item.managerNote}
                            {item.decidedBy ? ` (${item.decidedBy})` : ''}
                          </p>
                        ) : null}
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="empty">
                    {items.length
                      ? 'No research briefs match this filter.'
                      : 'No research briefs yet. Run a scan to find trending education topics from the web.'}
                  </div>
                )}
              </State>
            </Card>
          </div>

          <div>
            <Card
              title="Suggest a research topic"
              subtitle="Manual topics follow the same rule: Manager approval is required before writing."
            >
              <form onSubmit={submitManual} className="ops-form">
                <Field label="Topic">
                  <input
                    value={form.topic}
                    onChange={(e) => setForm({ ...form, topic: e.target.value })}
                    placeholder="e.g. Practical Python projects for beginners"
                  />
                </Field>
                <Field label="Why it matters / summary">
                  <textarea
                    rows={3}
                    value={form.summary}
                    onChange={(e) => setForm({ ...form, summary: e.target.value })}
                    placeholder="Audience need, angle, and what learners will get."
                  />
                </Field>
                <Field label="Primary source URL">
                  <input
                    value={form.sourceUrl}
                    onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })}
                    placeholder="https://..."
                  />
                </Field>
                <Field label="Supporting source URL" hint="Two independent sources are required before publishing.">
                  <input
                    value={form.secondSourceUrl}
                    onChange={(e) => setForm({ ...form, secondSourceUrl: e.target.value })}
                    placeholder="https://..."
                  />
                </Field>
                <div className="form-grid">
                  <Field label="Category">
                    <input
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                      placeholder="coding"
                    />
                  </Field>
                  <Field label="Primary keywords (comma separated)">
                    <input
                      value={form.keywords}
                      onChange={(e) => setForm({ ...form, keywords: e.target.value })}
                      placeholder="python projects, python practice"
                    />
                  </Field>
                </div>
                <Field label="Tags (comma separated)">
                  <input
                    value={form.tags}
                    onChange={(e) => setForm({ ...form, tags: e.target.value })}
                    placeholder="python, beginners, projects"
                  />
                </Field>
                <button type="submit" className="btn" disabled={busy === 'submit' || !form.topic.trim()}>
                  {busy === 'submit' ? 'Saving...' : 'Add to research queue'}
                </button>
              </form>
            </Card>

            <Card title="Editorial firewall" subtitle="Rules enforced by the server, not just the UI.">
              <ul className="listing">
                <li>
                  <span className="listing-main">
                    <strong>Research before writing</strong>
                    <small>A blog task only exists when an approved brief is attached.</small>
                  </span>
                  <Badge tone="good">Enforced</Badge>
                </li>
                <li>
                  <span className="listing-main">
                    <strong>Manager confirmation</strong>
                    <small>Pending briefs are approved automatically only above the fit and source bar.</small>
                  </span>
                  <Badge tone="good">Enforced</Badge>
                </li>
                <li>
                  <span className="listing-main">
                    <strong>Strict SEO audit</strong>
                    <small>600+ words, headings, FAQ, meta fields, keywords, tags, cover image and alt text.</small>
                  </span>
                  <Badge tone="good">Enforced</Badge>
                </li>
                <li>
                  <span className="listing-main">
                    <strong>No mock or demo content live</strong>
                    <small>Live publishing requires a real provider and blocks test/placeholder copy.</small>
                  </span>
                  <Badge tone="good">Enforced</Badge>
                </li>
              </ul>
            </Card>
          </div>
        </div>
      </Page>
    </Shell>
  );
}
