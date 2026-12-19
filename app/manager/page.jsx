'use client';

import { useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Notice, Page, State, StatusBadge, money, relativeTime, useApi } from '@/components/Ui';
import { api, company } from '@/lib/api';

export default function ManagerPage() {
  const [tab, setTab] = useState('manager');
  const leaders = useApi(() => company.leaders(), []);
  const thread = useApi(() => company.thread('ceo-manager'), []);
  const tasks = useApi(() => company.tasks('?limit=40'), []);
  const teams = useApi(() => company.teams(), []);
  const providers = useApi(() => company.providers(), []);
  const budget = useApi(() => company.budget(), []);
  const research = useApi(() => api('/api/company/research'), []);
  const [config, setConfig] = useState(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [researchBusy, setResearchBusy] = useState(null);
  const [message, setMessage] = useState(null);

  const runScan = async () => {
    setResearchBusy('scan');
    setMessage(null);
    try {
      const res = await api('/api/company/research/run', { method: 'POST' });
      setMessage(`Research scan finished: ${res?.added?.length || 0} new topic(s) found.`);
      await research.reload();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setResearchBusy(null);
    }
  };

  const decideResearch = async (id, decision) => {
    setResearchBusy(`${id}:${decision}`);
    setMessage(null);
    try {
      await api(`/api/company/research/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        body: { decision, decidedBy: 'manager', note: decision === 'approve' ? 'Approved for SEO blog writing' : 'Declined by Manager' },
      });
      await research.reload();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setResearchBusy(null);
    }
  };

  const manager = leaders.data?.manager;
  const submanagers = leaders.data?.submanagers || [];
  const selected = tab === 'manager' ? manager : submanagers.find((s) => s.id === tab);

  const modelsFor = (providerId) =>
    (providers.data || []).find((p) => p.id === providerId)?.models || [];

  const currentConfig = config?.id === selected?.id
    ? config
    : { id: selected?.id, providerId: selected?.providerId || '', modelId: selected?.modelId || '' };

  const saveConfig = async () => {
    setSaveBusy(true);
    setMessage(null);
    try {
      await company.updatePerson(selected.id, {
        providerId: currentConfig.providerId || null,
        modelId: currentConfig.modelId || null,
      });
      setMessage(`${selected.name} now uses its own provider.`);
      setConfig(null);
      await leaders.reload();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaveBusy(false);
    }
  };

  const teamOf = (teamId) => (teams.data || []).find((t) => t.id === teamId);

  return (
    <Shell pathname="/manager">
      <Page
        eyebrow="Leadership"
        title={tab === 'manager' ? 'Manager' : selected?.name || 'Manager'}
        subtitle={
          tab === 'manager'
            ? 'Allocates work across every team, reports to the CEO, and reviews drafts before they ship.'
            : 'Each team lead reviews their own team and reports to the Manager.'
        }
        actions={
          <div className="pill-toggle">
            <button
              type="button"
              className={tab === 'manager' ? 'is-active' : ''}
              onClick={() => {
                setTab('manager');
                setConfig(null);
              }}
            >
              Manager
            </button>
            {submanagers.length ? (
              <button
                type="button"
                className={tab !== 'manager' ? 'is-active' : ''}
                onClick={() => {
                  setTab(submanagers[0].id);
                  setConfig(null);
                }}
              >
                Team leads
              </button>
            ) : null}
          </div>
        }
      >
        {tab !== 'manager' ? (
          <div className="tabs">
            {submanagers.map((sub) => (
              <button
                key={sub.id}
                type="button"
                className={`tab${tab === sub.id ? ' is-active' : ''}`}
                onClick={() => {
                  setTab(sub.id);
                  setConfig(null);
                }}
              >
                {teamOf(sub.teamId)?.name || sub.subject}
              </button>
            ))}
          </div>
        ) : null}

        <State loading={leaders.loading} error={leaders.error} onRetry={leaders.reload}>
          {selected ? (
            <div className="split">
              <div>
                {tab === 'manager' ? (
                  <>
                    <Card
                      title="Internet Research & SEO Blog Approvals"
                      subtitle="No blog can be written or published without a Manager-approved research brief and SEO quality check."
                      actions={
                        <>
                          <a className="btn btn-ghost btn-sm" href="/research">
                            Research page
                          </a>
                          <a className="btn btn-ghost btn-sm" href="/editorial">
                            Editorial board
                          </a>
                          <button type="button" className="btn btn-sm" onClick={runScan} disabled={researchBusy === 'scan'}>
                            {researchBusy === 'scan' ? 'Scanning web…' : 'Scan trending topics'}
                          </button>
                        </>
                      }
                    >
                      <State loading={research.loading} error={research.error} onRetry={research.reload}>
                        {research.data?.items?.length ? (
                          <div className="table-wrap">
                            <table>
                              <thead>
                                <tr>
                                  <th>Researched Topic &amp; Keywords</th>
                                  <th>Fit</th>
                                  <th>Status</th>
                                  <th>Action</th>
                                </tr>
                              </thead>
                              <tbody>
                                {research.data.items.slice(0, 12).map((item) => (
                                  <tr key={item.id}>
                                    <td>
                                      <strong>{item.topic}</strong>
                                      <div className="soft" style={{ fontSize: 12, marginTop: 2 }}>
                                        {item.source}{item.sourceUrl ? <> · <a href={item.sourceUrl} target="_blank" rel="noreferrer">Source</a></> : null} · kw: <em>{item.primaryKeyword}</em>
                                      </div>
                                    </td>
                                    <td><Badge tone={item.fitScore >= 75 ? 'good' : 'neutral'}>{item.fitScore}/100</Badge></td>
                                    <td><StatusBadge status={item.status} /></td>
                                    <td>
                                      {item.status === 'pending_manager' ? (
                                        <div className="row-actions">
                                          <button
                                            type="button"
                                            className="btn btn-sm"
                                            disabled={Boolean(researchBusy)}
                                            onClick={() => decideResearch(item.id, 'approve')}
                                          >
                                            Approve
                                          </button>
                                          <button
                                            type="button"
                                            className="btn btn-danger btn-sm"
                                            disabled={Boolean(researchBusy)}
                                            onClick={() => decideResearch(item.id, 'reject')}
                                          >
                                            Reject
                                          </button>
                                        </div>
                                      ) : (
                                        <span className="soft" style={{ fontSize: 12 }}>{item.managerNote || item.status}</span>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className="empty">
                            No research briefs yet. Click <strong>Scan trending topics</strong> to discover educational &amp; skill topics from the web.
                          </div>
                        )}
                      </State>
                    </Card>

                    <Card
                      title="What the Manager is doing"
                    subtitle="Assignments handed to the working agents."
                    actions={
                      <button type="button" className="btn btn-quiet btn-sm" onClick={tasks.reload}>
                        Refresh
                      </button>
                    }
                  >
                    <State loading={tasks.loading} error={tasks.error} onRetry={tasks.reload}>
                      {tasks.data?.length ? (
                        <div className="table-wrap">
                          <table>
                            <thead>
                              <tr>
                                <th>Assignment</th>
                                <th>Agent</th>
                                <th>Type</th>
                                <th>Status</th>
                                <th>Updated</th>
                              </tr>
                            </thead>
                            <tbody>
                              {tasks.data.slice(0, 20).map((task) => (
                                <tr key={task.id}>
                                  <td>
                                    <strong>{task.title}</strong>
                                  </td>
                                  <td className="soft">{task.agentName}</td>
                                  <td>
                                    <Badge>{task.type}</Badge>
                                  </td>
                                  <td>
                                    <StatusBadge status={task.status} />
                                  </td>
                                  <td className="soft">{relativeTime(task.updatedAt)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="empty">No assignments yet. Run a cycle from the dashboard.</div>
                      )}
                    </State>
                    </Card>
                  </>
                ) : (
                  <Card title={`${teamOf(selected.teamId)?.name || 'Team'} roster`} subtitle={selected.persona}>
                    <ul className="listing">
                      {(teamOf(selected.teamId)?.members || []).map((member) => (
                        <li key={member.id}>
                          <span className="listing-main">
                            <strong>{member.name}</strong>
                            <small>{member.title || member.subject}</small>
                          </span>
                          <StatusBadge status={member.status} />
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}

                <Card
                  title="CEO ↔ Manager thread"
                  subtitle="The full record of direction and reply, visible to you."
                >
                  <State loading={thread.loading} error={thread.error} onRetry={thread.reload}>
                    {thread.data?.messages?.length ? (
                      <div className="thread">
                        {thread.data.messages.slice(-12).map((msg) =>
                          msg.kind === 'private-marker' ? (
                            <div key={msg.id} className="msg msg--private-marker">
                              <div className="msg-body">{msg.body}</div>
                            </div>
                          ) : (
                            <div key={msg.id} className={`msg msg--${msg.fromRole}`}>
                              <div className="msg-head">
                                <strong>{msg.fromName || msg.fromRole}</strong>
                                <span>→ {msg.toRole || 'everyone'}</span>
                                <span>· {relativeTime(msg.createdAt)}</span>
                              </div>
                              <div className="msg-body">{msg.body}</div>
                            </div>
                          ),
                        )}
                      </div>
                    ) : (
                      <div className="empty">Nothing yet — the first hourly cycle writes here.</div>
                    )}
                  </State>
                </Card>
              </div>

              <div>
                <Card title="Profile">
                  <div className="kv">
                    <div>
                      <span>Name</span>
                      <strong>{selected.name}</strong>
                    </div>
                    <div>
                      <span>Title</span>
                      <strong>{selected.title || (tab === 'manager' ? 'Manager' : 'Team lead')}</strong>
                    </div>
                    <div>
                      <span>Team</span>
                      <strong>{teamOf(selected.teamId)?.name || 'All teams'}</strong>
                    </div>
                  </div>
                </Card>

                <Card
                  title="Dedicated provider"
                  subtitle="Its own key pool, so leadership traffic never uses the agents' keys."
                >
                  <Field label="Provider">
                    <select
                      value={currentConfig.providerId}
                      onChange={(e) => setConfig({ ...currentConfig, providerId: e.target.value, modelId: '' })}
                    >
                      <option value="">— none —</option>
                      {(providers.data || []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Model">
                    <select
                      value={currentConfig.modelId}
                      onChange={(e) => setConfig({ ...currentConfig, modelId: e.target.value })}
                      disabled={!currentConfig.providerId}
                    >
                      <option value="">— none —</option>
                      {modelsFor(currentConfig.providerId).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.modelId}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <button type="button" className="btn btn-sm" onClick={saveConfig} disabled={saveBusy}>
                    {saveBusy ? 'Saving…' : 'Save provider'}
                  </button>
                  <Notice>{message}</Notice>
                </Card>

                <Card title="Spend this month" subtitle="Per-agent caps are set by the Manager and shown on each agent.">
                  {budget.data ? (
                    <ul className="listing">
                      {Object.entries(budget.data.caps).slice(0, 8).map(([agentId, cap]) => {
                        const person = (leaders.data?.submanagers || []).find((p) => p.id === agentId);
                        return (
                          <li key={agentId}>
                            <span className="listing-main">
                              <strong>{person?.name || agentId.slice(0, 8)}</strong>
                              <small>{money(budget.data.byAgent[agentId] || 0, 4)} spent</small>
                            </span>
                            <Badge tone="neutral">cap {money(cap)}</Badge>
                          </li>
                        );
                      })}
                      {!Object.keys(budget.data.caps).length ? (
                        <li>
                          <span className="soft">No caps allocated yet.</span>
                        </li>
                      ) : null}
                    </ul>
                  ) : (
                    <p className="soft">Loading…</p>
                  )}
                </Card>
              </div>
            </div>
          ) : (
            <div className="empty">No Manager configured. Run the seed script to create the roster.</div>
          )}
        </State>
      </Page>
    </Shell>
  );
}
