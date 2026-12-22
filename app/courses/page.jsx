'use client';

import { useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { RangeStatsBar } from '@/components/RangeFilter';
import { Badge, Card, Notice, Page, State, StatusBadge, Stat, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

/*
 * Courses.
 *
 * Every course draft an agent has generated, with its subject, price, outline
 * size and review state. Pending courses can be approved (which publishes the
 * generated course to Edulari) or rejected (which deletes it from Edulari and
 * removes the local draft — permanent).
 */

const STATUS_TABS = [
  { key: 'all', label: 'All' },
  { key: 'pending_approval', label: 'Pending approval' },
  { key: 'published', label: 'Published' },
  { key: 'approved', label: 'Approved' },
  { key: 'draft', label: 'Draft' },
];

const EXTRA_STATUS_LABELS = {
  rejected: 'Rejected',
  archived: 'Archived',
  unpublished: 'Unpublished',
};

function statusLabel(key) {
  if (key === 'all') return 'All';
  const known = STATUS_TABS.find((entry) => entry.key === key);
  if (known) return known.label;
  if (EXTRA_STATUS_LABELS[key]) return EXTRA_STATUS_LABELS[key];
  return String(key || 'unknown').replace(/_/g, ' ');
}

function parseStructure(raw) {
  if (!raw) return { sections: [], description: '', title: '' };
  if (typeof raw === 'object') {
    return {
      sections: Array.isArray(raw.sections) ? raw.sections : [],
      description: typeof raw.description === 'string' ? raw.description : '',
      title: typeof raw.title === 'string' ? raw.title : '',
    };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { sections: [], description: '', title: '' };
    return {
      sections: Array.isArray(parsed.sections) ? parsed.sections : [],
      description: typeof parsed.description === 'string' ? parsed.description : '',
      title: typeof parsed.title === 'string' ? parsed.title : '',
    };
  } catch {
    return { sections: [], description: '', title: '' };
  }
}

function lessonType(lesson) {
  return String(lesson?.type || 'text').toLowerCase();
}

function inr(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n) || n <= 0) return 'Free';
  return '₹' + n.toLocaleString('en-IN');
}

export default function CoursesPage() {
  const list = useApi(async () => {
    const [courses, people] = await Promise.all([
      company.courses(),
      company.people().catch(() => []),
    ]);
    return {
      courses: Array.isArray(courses) ? courses : [],
      people: Array.isArray(people) ? people : [],
    };
  }, []);

  const [status, setStatus] = useState('all');
  const [subject, setSubject] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');
  const [confirmReject, setConfirmReject] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const data = list.data;
  const courses = data?.courses || [];
  const agentById = useMemo(() => {
    const map = {};
    for (const person of data?.people || []) map[person.id] = person;
    return map;
  }, [data]);

  const subjects = useMemo(() => {
    const set = new Set();
    for (const row of courses) if (row.subject) set.add(row.subject);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [courses]);

  const statusTabs = useMemo(() => {
    const extras = [];
    for (const row of courses) {
      const key = String(row.status || 'unknown');
      if (!STATUS_TABS.some((entry) => entry.key === key) && !extras.includes(key)) extras.push(key);
    }
    return [...STATUS_TABS, ...extras.map((key) => ({ key, label: statusLabel(key) }))];
  }, [courses]);

  const counts = useMemo(() => {
    const map = { all: courses.length };
    for (const row of courses) {
      const key = String(row.status || 'unknown');
      map[key] = (map[key] || 0) + 1;
    }
    return map;
  }, [courses]);

  const enriched = useMemo(() => {
    return courses.map((row) => {
      const outline = parseStructure(row.structure);
      let lessons = 0;
      let quizzes = 0;
      let assignments = 0;
      let videos = 0;
      for (const section of outline.sections) {
        const rows = Array.isArray(section?.lessons) ? section.lessons : [];
        lessons += rows.length;
        for (const lesson of rows) {
          const type = lessonType(lesson);
          if (type === 'quiz') quizzes += 1;
          if (type === 'assignment') assignments += 1;
          if (type === 'video') videos += 1;
        }
      }
      const agent = agentById[row.agent_id] || null;
      return {
        ...row,
        outline,
        sectionCount: outline.sections.length,
        lessonCount: lessons,
        quizCount: quizzes,
        assignmentCount: assignments,
        videoCount: videos,
        agentName: agent?.name || agent?.title || 'Unknown agent',
        agentUsername: agent?.username || '',
        updatedMs: Date.parse(row.updated_at || row.created_at || '') || 0,
      };
    });
  }, [courses, agentById]);

  const needle = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    return enriched
      .filter((row) => (status === 'all' ? true : String(row.status || 'unknown') === status))
      .filter((row) => (subject ? row.subject === subject : true))
      .filter((row) => {
        if (!needle) return true;
        return (
          String(row.title || '').toLowerCase().includes(needle) ||
          String(row.subject || '').toLowerCase().includes(needle) ||
          String(row.agentName || '').toLowerCase().includes(needle) ||
          String(row.agentUsername || '').toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => b.updatedMs - a.updatedMs);
  }, [enriched, status, subject, needle]);

  const pendingCount = counts.pending_approval || 0;
  const publishedCount = counts.published || 0;
  const lessonTotal = enriched.reduce((sum, row) => sum + row.lessonCount, 0);

  const flash = (message) => {
    setNotice(message);
    setError('');
  };
  const fail = (err, fallback) => {
    setError(err?.message || fallback);
    setNotice('');
  };

  const review = async (row, action) => {
    if (action === 'reject' && confirmReject !== row.id) {
      setConfirmReject(row.id);
      return;
    }
    setBusy(row.id + ':' + action);
    try {
      if (action === 'approve') {
        await company.approveCourse(row.id);
        flash(`Approved and published “${row.title}” to Edulari.`);
      } else {
        await company.rejectCourse(row.id);
        setConfirmReject('');
        flash(`Rejected “${row.title}”. The generated course was removed from Edulari and the draft deleted.`);
      }
      await list.reload();
    } catch (err) {
      fail(err, action === 'approve' ? 'Could not approve this course.' : 'Could not reject this course.');
    } finally {
      setBusy('');
    }
  };

  return (
    <Shell pathname="/courses">
      <Page
        eyebrow="Content"
        title="Courses"
        subtitle="Course drafts generated by agents, their outlines, subjects and prices. Pending courses wait here for an owner decision before anything reaches Edulari."
        actions={
          <>
            <a className="btn btn-ghost" href="/owner">
              Approvals
            </a>
            <button type="button" className="btn btn-quiet" onClick={() => list.reload()} disabled={list.loading}>
              Refresh
            </button>
          </>
        }
      >
        <RangeStatsBar sections={['courses']} />
        {notice ? <Notice tone="ok">{notice}</Notice> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}

        <div className="grid grid-4 ops-stats">
          <Stat label="Courses" value={String(courses.length)} note={`${enriched.length} draft${enriched.length === 1 ? '' : 's'} in total`} />
          <Stat
            label="Pending approval"
            value={String(pendingCount)}
            note={pendingCount ? 'Waiting on an owner decision' : 'Nothing waiting'}
            tone={pendingCount ? 'warn' : 'good'}
          />
          <Stat label="Published" value={String(publishedCount)} note="Live on Edulari" tone="good" />
          <Stat label="Lessons" value={String(lessonTotal)} note="Across every course outline" />
        </div>

        <State loading={list.loading && !data} error={list.error} onRetry={() => list.reload()}>
          {data ? (
            <>
              <Card className="courses-filters">
                <div className="courses-filter-row">
                  <label className="field courses-search">
                    <span>Search</span>
                    <input
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Title, subject or agent…"
                    />
                  </label>
                  <label className="field courses-subject">
                    <span>Subject</span>
                    <select value={subject} onChange={(event) => setSubject(event.target.value)}>
                      <option value="">All subjects</option>
                      {subjects.map((entry) => (
                        <option key={entry} value={entry}>
                          {entry}
                        </option>
                      ))}
                    </select>
                  </label>
                  {(query || subject || status !== 'all') ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost courses-clear"
                      onClick={() => {
                        setQuery('');
                        setSubject('');
                        setStatus('all');
                      }}
                    >
                      Clear filters
                    </button>
                  ) : null}
                </div>
                <div className="tabs courses-tabs">
                  {statusTabs.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      className={'tab' + (status === entry.key ? ' is-active' : '')}
                      onClick={() => setStatus(entry.key)}
                    >
                      {entry.label}
                      <span className="courses-tab-count">{counts[entry.key] || 0}</span>
                    </button>
                  ))}
                </div>
              </Card>

              {filtered.length ? (
                <div className="courses-list">
                  {filtered.map((row) => {
                    const pending = row.status === 'pending_approval';
                    const approving = busy === row.id + ':approve';
                    const rejecting = busy === row.id + ':reject';
                    const confirming = confirmReject === row.id;
                    return (
                      <Card key={row.id} className="courses-card">
                        <div className="courses-head">
                          <div className="courses-title">
                            <h3>{row.title}</h3>
                            <div className="courses-badges">
                              <StatusBadge status={row.status} />
                              {row.subject ? <Badge tone="neutral">{row.subject}</Badge> : null}
                              <Badge tone={Number(row.price_inr || 0) > 0 ? 'good' : 'neutral'}>
                                {inr(row.price_inr)}
                              </Badge>
                            </div>
                          </div>
                          <div className="courses-owner">
                            <strong>{row.agentName}</strong>
                            {row.agentUsername ? <span className="work-handle">@{row.agentUsername}</span> : null}
                          </div>
                        </div>

                        <div className="courses-stats">
                          <span>
                            <strong>{row.sectionCount}</strong> section{row.sectionCount === 1 ? '' : 's'}
                          </span>
                          <span>
                            <strong>{row.lessonCount}</strong> lesson{row.lessonCount === 1 ? '' : 's'}
                          </span>
                          <span>
                            <strong>{row.quizCount}</strong> quiz{row.quizCount === 1 ? '' : 'zes'}
                          </span>
                          <span>
                            <strong>{row.assignmentCount}</strong> assignment{row.assignmentCount === 1 ? '' : 's'}
                          </span>
                          {row.videoCount ? (
                            <span>
                              <strong>{row.videoCount}</strong> video{row.videoCount === 1 ? '' : 's'}
                            </span>
                          ) : null}
                          <span className="soft">Updated {relativeTime(row.updated_at || row.created_at)}</span>
                          {row.edulari_course_id ? (
                            <span className="soft">
                              Edulari id <code>{String(row.edulari_course_id).slice(0, 12)}</code>
                            </span>
                          ) : null}
                        </div>

                        {row.outline.description ? (
                          <p className="courses-desc">{row.outline.description}</p>
                        ) : null}

                        {row.outline.sections.length ? (
                          <details className="courses-outline">
                            <summary>View course outline</summary>
                            <ol className="courses-sections">
                              {row.outline.sections.map((section, index) => {
                                const lessons = Array.isArray(section?.lessons) ? section.lessons : [];
                                return (
                                  <li key={index}>
                                    <div className="courses-section-head">
                                      <strong>{section?.title || `Section ${index + 1}`}</strong>
                                      <span className="soft">
                                        {lessons.length} lesson{lessons.length === 1 ? '' : 's'}
                                      </span>
                                    </div>
                                    {lessons.length ? (
                                      <ul className="courses-lessons">
                                        {lessons.map((lesson, lessonIndex) => (
                                          <li key={lessonIndex}>
                                            <span>{lesson?.title || `Lesson ${lessonIndex + 1}`}</span>
                                            <Badge tone="neutral">{lessonType(lesson)}</Badge>
                                          </li>
                                        ))}
                                      </ul>
                                    ) : null}
                                  </li>
                                );
                              })}
                            </ol>
                          </details>
                        ) : (
                          <p className="soft courses-no-outline">
                            No structured outline stored for this course yet.
                          </p>
                        )}

                        {pending ? (
                          <div className="courses-review">
                            <div className="courses-review-note">
                              Approving publishes the generated course to Edulari. Rejecting deletes it from
                              Edulari and removes this draft permanently.
                            </div>
                            <div className="courses-review-actions">
                              <button
                                type="button"
                                className="btn"
                                onClick={() => review(row, 'approve')}
                                disabled={approving || rejecting}
                              >
                                {approving ? 'Publishing…' : 'Approve & publish'}
                              </button>
                              <button
                                type="button"
                                className={'btn ' + (confirming ? 'btn-danger' : 'btn-ghost')}
                                onClick={() => review(row, 'reject')}
                                disabled={approving || rejecting}
                              >
                                {rejecting ? 'Removing…' : confirming ? 'Confirm reject — delete permanently' : 'Reject'}
                              </button>
                              {confirming ? (
                                <button
                                  type="button"
                                  className="btn btn-ghost"
                                  onClick={() => setConfirmReject('')}
                                  disabled={approving || rejecting}
                                >
                                  Cancel
                                </button>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <div className="empty">
                  <strong>
                    {courses.length
                      ? 'No courses match these filters.'
                      : 'No courses yet.'}
                  </strong>
                  <small>
                    {courses.length
                      ? 'Try another status tab, subject or search term.'
                      : 'Agents submit generated courses here for approval. Once one is generated it appears in this list.'}
                  </small>
                </div>
              )}
            </>
          ) : null}
        </State>
      </Page>
    </Shell>
  );
}
