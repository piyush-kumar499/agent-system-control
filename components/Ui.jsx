'use client';

export function Page({ title, subtitle, actions, children }) {
  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>{title}</h1>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {actions ? <div className="page-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function Card({ title, children, className = '' }) {
  return (
    <div className={`card ${className}`}>
      {title ? <h2>{title}</h2> : null}
      {children}
    </div>
  );
}

export function State({ loading, error, empty, children }) {
  if (loading) return <p className="muted">Loading…</p>;
  if (error) return <p className="error">{error.message || String(error)}</p>;
  if (empty) return <p className="muted">{empty}</p>;
  return children;
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function Badge({ tone = 'neutral', children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
