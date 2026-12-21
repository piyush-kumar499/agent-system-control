'use client';

import { useEffect, useState } from 'react';

/* ── Layout primitives ─────────────────────────────────────────────────── */

export function Page({ eyebrow, title, subtitle, actions, className = '', children }) {
  return (
    <section className={`page ${className}`.trim()}>
      <header className="page-head">
        <div>
          {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
          <h1>{title}</h1>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {actions ? <div className="page-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function Card({ title, subtitle, actions, children, className = '' }) {
  return (
    <div className={`card ${className}`}>
      {title || actions ? (
        <div className="card-head">
          <div>
            {title ? <h2>{title}</h2> : null}
            {subtitle ? <p className="sub">{subtitle}</p> : null}
          </div>
          {actions ? <div className="page-actions">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

/**
 * A titled section whose body hides behind a chevron. `meta` renders inline
 * next to the title so counts stay visible while the section is collapsed.
 */
export function Collapsible({ title, meta, hint, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`collapse${open ? ' is-open' : ''}`}>
      <h3 className="collapse-head">
        <button
          type="button"
          className="collapse-toggle"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <span className="chevron" aria-hidden="true" />
          <span className="collapse-title">{title}</span>
          {meta ? <span className="collapse-meta">{meta}</span> : null}
        </button>
        {hint ? <span className="collapse-hint">{hint}</span> : null}
      </h3>
      {open ? <div className="collapse-body">{children}</div> : null}
    </section>
  );
}

export function Stat({ label, value, note, tone }) {
  return (
    <div className="card stat-card">
      <span className="stat-label">{label}</span>
      <strong className={`stat${tone ? ` stat--${tone}` : ''}`}>{value}</strong>
      {note ? <span className="stat-note">{note}</span> : null}
    </div>
  );
}

export function Badge({ tone = 'neutral', children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

const STATUS_TONE = {
  published: 'good',
  approved: 'good',
  done: 'good',
  active: 'good',
  approve: 'good',
  assigned: 'neutral',
  waiting: 'warn',
  queued: 'neutral',
  review: 'warn',
  revise: 'warn',
  pending: 'warn',
  pending_approval: 'warn',
  pending_manager: 'warn',
  held: 'warn',
  blocked: 'warn',
  published_draft: 'good',
  searching: 'neutral',
  warn: 'warn',
  failed: 'bad',
  rejected: 'bad',
  error: 'bad',
  disabled: 'bad',
  generated: 'good',
  fallback: 'warn',
  processing: 'neutral',
};

export function StatusBadge({ status }) {
  const key = String(status || '').toLowerCase();
  return <Badge tone={STATUS_TONE[key] || 'neutral'}>{STATUS_TONE[key] ? label(key) : status}</Badge>;
}

function label(value) {
  const map = {
    published: 'Published',
    approved: 'Approved',
    done: 'Done',
    active: 'Active',
    assigned: 'Assigned',
    waiting: 'Waiting on image',
    queued: 'Queued',
    review: 'In review',
    revise: 'Needs revision',
    pending: 'Pending',
    processing: 'Processing',
    generated: 'Generated',
    fallback: 'Fallback used',
    pending_approval: 'Pending approval',
    pending_manager: 'Pending manager',
    held: 'Held by SEO gate',
    blocked: 'Blocked',
    warn: 'Warning',
    failed: 'Failed',
    rejected: 'Rejected',
    error: 'Error',
    disabled: 'Disabled',
  };
  return map[value] || value;
}

/* ── Async state ───────────────────────────────────────────────────────── */

export function State({ loading, error, empty, children, onRetry }) {
  if (loading) {
    return (
      <div className="empty" role="status" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        Loading…
      </div>
    );
  }
  if (error) {
    return (
      <div className="empty">
        <strong className="error">{error.message || String(error)}</strong>
        <small className="soft">
          The control API is on {process.env.NEXT_PUBLIC_AGENT_API_URL || 'http://127.0.0.1:4000'} — check that it is running.
        </small>
        {onRetry ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
            Try again
          </button>
        ) : null}
      </div>
    );
  }
  if (empty) return <div className="empty">{empty}</div>;
  return children;
}

/** Fetch on mount, keep the last good value while refreshing. */
export function useApi(loader, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const reload = async () => {
    try {
      const next = await loader();
      setData(next);
      setError(null);
    } catch (err) {
      if (err?.status === 401) {
        window.location.replace('/login');
        return;
      }
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const next = await loader();
        if (alive) {
          setData(next);
          setError(null);
        }
      } catch (err) {
        if (!alive) return;
        if (err?.status === 401) {
          window.location.replace('/login');
          return;
        }
        setError(err);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, loading, reload, setData };
}

/* ── Forms ─────────────────────────────────────────────────────────────── */

export function Field({ label: text, hint, children }) {
  return (
    <label className="field">
      <span>{text}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function Notice({ tone = 'ok', children }) {
  if (!children) return null;
  return <p className={`notice notice--${tone}`}>{children}</p>;
}

export function money(value, digits = 2) {
  const n = Number(value || 0);
  return `$${n.toFixed(digits)}`;
}

export function relativeTime(iso) {
  if (!iso) return '—';
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '—';
  const seconds = Math.round((Date.now() - then) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return new Date(then).toLocaleDateString();
}

export function shortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}
