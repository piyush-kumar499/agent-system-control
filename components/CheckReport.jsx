'use client';

import { Badge } from '@/components/Ui';

const STATUS_TONE = {
  pass: 'good',
  warn: 'warn',
  fail: 'bad',
  blocked: 'warn',
  running: 'neutral',
};

const STATUS_LABEL = {
  pass: 'Passed',
  warn: 'Warning',
  fail: 'Failed',
  blocked: 'Owner-only',
  running: 'Running',
};

export function emptyCheckProgress() {
  return { items: [], summary: null, running: null };
}

/** Fold a streamed `check` SSE event into the live progress state. */
export function applyCheckProgress(current, event) {
  const prev = current || emptyCheckProgress();
  if (!event) return prev;
  if (event.phase === 'start') {
    return {
      ...prev,
      running: event.check || null,
      summary: {
        ...(event.summary || {}),
        total: event.total || prev.summary?.total || 0,
        completed: event.summary?.completed ?? (prev.items || []).length,
        running: true,
      },
    };
  }
  const item = event.check;
  const items = item
    ? [...(prev.items || []).filter((entry) => entry.key !== item.key), item]
    : prev.items || [];
  return {
    ...prev,
    items,
    running: null,
    summary: {
      ...(event.summary || {}),
      total: event.total || prev.summary?.total || items.length,
      completed: event.summary?.completed ?? items.length,
      running: Boolean(event.summary?.running),
    },
  };
}

/**
 * Render verified server-check evidence, both live during a check and on the
 * persisted message metadata (`meta.checks`).
 */
export default function CheckReport({ checks, title = 'Server checks' }) {
  if (!checks) return null;
  const items = Array.isArray(checks.items) ? checks.items : [];
  const summary = checks.summary || {};
  const total = Number(summary.total || items.length || 0);
  const completed = Number(summary.completed ?? items.length ?? 0);
  const pass = Number(summary.pass || 0);
  const warn = Number(summary.warn || 0);
  const fail = Number(summary.fail || 0);
  const blocked = Number(summary.blocked || 0);
  const running = Boolean(checks.running || summary.running);
  const overall = summary.status || (fail > 0 ? 'fail' : warn > 0 ? 'warn' : 'pass');
  const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;

  return (
    <div className="check-report" role="status" aria-live="polite">
      <div className="check-report-head">
        <strong>{title}</strong>
        <Badge tone={running ? 'neutral' : STATUS_TONE[overall] || 'neutral'}>
          {running ? `Running ${completed}/${total || '?'}` : STATUS_LABEL[overall] || overall}
        </Badge>
        <span className="soft check-counts">
          {pass} passed · {warn} warning{warn === 1 ? '' : 's'} · {fail} failed · {blocked} owner-only
        </span>
      </div>
      {total > 0 ? (
        <div className="check-bar" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {items.length ? (
        <ul className="check-list">
          {items.map((item) => (
            <li key={item.key || item.title} className={`check-item check-item--${item.status || 'info'}`}>
              <div className="check-item-head">
                <Badge tone={STATUS_TONE[item.status] || 'neutral'}>
                  {STATUS_LABEL[item.status] || item.status || 'Info'}
                </Badge>
                <strong>{item.title}</strong>
                {item.durationMs ? <span className="soft check-ms">{item.durationMs} ms</span> : null}
              </div>
              {item.detail ? <p className="check-detail">{item.detail}</p> : null}
              {item.evidence?.length ? (
                <ul className="check-evidence">
                  {item.evidence.map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {checks.running ? (
        <div className="check-running">
          <span className="typing" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Running {checks.running.title}…
        </div>
      ) : null}
    </div>
  );
}
