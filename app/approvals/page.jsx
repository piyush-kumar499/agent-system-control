'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Page, State } from '@/components/Ui';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

export default function ApprovalsPage() {
  const { data, error, loading, reload } = useLoad('/api/approvals');
  const escalations = useLoad('/api/escalations');
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);

  const act = async (id, action) => {
    setBusy(`${id}:${action}`);
    setActionError(null);
    try {
      await api(`/api/approvals/${id}/${action}`, {
        method: 'POST',
        body: action === 'reject' ? { notes: notes[id] || '' } : {},
      });
      await reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Shell>
      <Page title="Approvals" subtitle="Review pending courses. Nothing is published without your approval.">
        {actionError ? <p className="error">{actionError.message}</p> : null}
        <State loading={loading} error={error} empty={!data?.length ? 'The approval queue is empty.' : null}>
          {(data || []).map((course) => {
            let structure;
            try {
              structure = JSON.parse(course.structure || '{}');
            } catch {
              structure = {};
            }
            return (
              <Card key={course.id}>
                <div className="page-head">
                  <div>
                    <h2 style={{ margin: 0 }}>{course.title}</h2>
                    <p className="muted">{course.subject} · ₹{course.price_inr} · agent {course.agent_id}</p>
                  </div>
                  <div className="row-actions">
                    <button
                      className="btn"
                      type="button"
                      disabled={busy}
                      onClick={() => act(course.id, 'approve')}
                    >
                      {busy === `${course.id}:approve` ? 'Publishing…' : 'Approve & publish'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-2">
                  <div>
                    <h3>Structure</h3>
                    {(structure.sections || []).map((section, i) => (
                      <div key={i} style={{ marginBottom: 10 }}>
                        <strong>{section.title || `Section ${i + 1}`}</strong>
                        <ul>
                          {(section.lessons || []).map((lesson, j) => (
                            <li key={j} className="muted">{lesson.title} <span className="badge badge-neutral">{lesson.type}</span></li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                  <div>
                    <Field label="Rejection notes">
                      <textarea
                        value={notes[course.id] || ''}
                        onChange={(e) => setNotes((n) => ({ ...n, [course.id]: e.target.value }))}
                        placeholder="Tell the agent what to revise"
                      />
                    </Field>
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={busy}
                      onClick={() => {
                        if (!window.confirm('Reject and delete this draft? The generated course and its lessons will be permanently removed from Edulari.')) return;
                        act(course.id, 'reject');
                      }}
                    >
                      {busy === `${course.id}:reject` ? 'Deleting…' : 'Reject & delete draft'}
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </State>

        <Card title="Escalations">
          {!escalations.data?.length ? (
            <p className="muted">No open escalations.</p>
          ) : (
            <table>
              <thead><tr><th>When</th><th>Agent</th><th>Kind</th><th>Question</th><th>Status</th></tr></thead>
              <tbody>
                {escalations.data.map((e) => (
                  <tr key={e.id}>
                    <td className="muted">{e.created_at}</td>
                    <td className="mono">{e.agent_id}</td>
                    <td>{e.kind}</td>
                    <td>{e.question}</td>
                    <td><Badge tone={/^(resolved|closed|dismissed)$/i.test(e.status) ? 'good' : 'bad'}>{e.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </Page>
    </Shell>
  );
}
