'use client';

import { useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { Card, Notice, Page, State } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Global search.
 *
 * One query fans out across the company's records: agents, teams, tasks,
 * channel messages, leader threads, blogs, courses, research, directives,
 * escalations, providers, models, alerts, activity and the audit log.
 * Results are grouped by source with a snippet and a link to the page that
 * owns the record. Matching treats LIKE wildcards (% and _) literally.
 */

const LIMITS = [5, 10, 20];

export default function SearchPage() {
  const [query, setQuery] = useState('');
  const [types, setTypes] = useState([]);
  const [limit, setLimit] = useState(5);
  const [available, setAvailable] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);

  const trimmed = query.trim();
  const typesKey = types.join(',');

  useEffect(() => {
    if (trimmed.length < 2) {
      setData(null);
      setLoading(false);
      setError('');
      return undefined;
    }
    let alive = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const result = await company.search(trimmed, { limit, types: typesKey });
        if (!alive) return;
        setData(result);
        if (Array.isArray(result?.available) && result.available.length) {
          setAvailable(result.available);
        }
      } catch (err) {
        if (!alive) return;
        setError(err?.message || 'Search failed.');
        setData(null);
      } finally {
        if (alive) setLoading(false);
      }
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [trimmed, typesKey, limit, nonce]);

  const toggleType = (key) => {
    setTypes((current) =>
      current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key],
    );
  };

  const groups = data?.groups || [];
  const total = data?.total || 0;
  const canSearch = trimmed.length >= 2;

  const summary = useMemo(() => {
    if (!canSearch) return '';
    if (loading && !data) return 'Searching…';
    if (!data) return '';
    const groupCount = groups.length;
    return `${total} result${total === 1 ? '' : 's'} across ${groupCount} source${groupCount === 1 ? '' : 's'} for “${data.query || trimmed}”`;
  }, [canSearch, loading, data, groups.length, total, trimmed]);

  return (
    <Shell pathname="/search">
      <Page
        eyebrow="Setup"
        title="Global search"
        subtitle="Find any agent, record or event the company has produced — grouped by source, with a snippet and a link straight to it."
      >
        <Card className="search-card">
          <form
            className="search-bar"
            onSubmit={(event) => {
              event.preventDefault();
              if (trimmed.length >= 2) setNonce((value) => value + 1);
            }}
          >
            <input
              type="search"
              className="search-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search agents, @usernames, blogs, courses, messages, escalations, providers, audit actions…"
              aria-label="Global search query"
              autoFocus
            />
            <label className="search-limit">
              <span>Per source</span>
              <select value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
                {LIMITS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            {query ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setQuery('');
                  setData(null);
                }}
              >
                Clear
              </button>
            ) : null}
          </form>

          {available.length ? (
            <div className="search-chips" role="group" aria-label="Filter by source">
              <button
                type="button"
                className={'search-chip' + (types.length === 0 ? ' is-active' : '')}
                onClick={() => setTypes([])}
              >
                All sources
              </button>
              {available.map((source) => (
                <button
                  key={source.type}
                  type="button"
                  className={'search-chip' + (types.includes(source.type) ? ' is-active' : '')}
                  onClick={() => toggleType(source.type)}
                >
                  {source.label}
                </button>
              ))}
            </div>
          ) : null}
        </Card>

        {error ? <Notice tone="bad">{error}</Notice> : null}

        {!canSearch ? (
          <div className="empty search-hint">
            <strong>Type at least two characters to search.</strong>
            <small>
              Try an agent name or @username, a blog title, a course subject, a phrase from a company
              message, an escalation question, a provider or model id, or an audit action such as
              “update_retention”.
            </small>
          </div>
        ) : (
          <>
            {summary ? (
              <div className="search-summary">
                <span>{summary}</span>
                {types.length ? (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setTypes([])}>
                    Clear source filter
                  </button>
                ) : null}
              </div>
            ) : null}

            <State loading={loading && !data}>
              {groups.length ? (
                <div className="search-groups">
                  {groups.map((group) => (
                    <Card
                      key={group.type}
                      title={group.label}
                      subtitle={
                        group.hasMore
                          ? `Showing ${group.items.length} — refine the query to narrow it down`
                          : `${group.items.length} match${group.items.length === 1 ? '' : 'es'}`
                      }
                      actions={
                        <a className="btn btn-sm btn-ghost" href={group.href}>
                          Open {group.label}
                        </a>
                      }
                    >
                      <div className="search-items">
                        {group.items.map((item) => (
                          <a key={group.type + ':' + item.id} className="search-item" href={item.href}>
                            <strong>{item.title}</strong>
                            {item.subtitle ? <span className="search-item-sub">{item.subtitle}</span> : null}
                            {item.snippet ? <p className="search-item-snippet">{item.snippet}</p> : null}
                          </a>
                        ))}
                      </div>
                    </Card>
                  ))}
                </div>
              ) : loading ? null : data ? (
                <div className="empty">
                  <strong>No records match “{data.query || trimmed}”{types.length ? ' in the selected sources' : ''}.</strong>
                  <small>Check the spelling, try a shorter phrase, or clear the source filters.</small>
                </div>
              ) : null}
            </State>
          </>
        )}
      </Page>
    </Shell>
  );
}
