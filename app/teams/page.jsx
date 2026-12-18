'use client';

import Shell from '@/components/Shell';
import { Badge, Card, Page, State, StatusBadge, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

export default function TeamsPage() {
  const teams = useApi(() => company.teams(), []);
  const providers = useApi(() => company.providers(), []);

  return (
    <Shell pathname="/teams">
      <Page
        eyebrow="Organisation"
        title="Teams"
        subtitle="Six teams, one reporting line. Every team has a lead who reviews work before it ships."
        actions={
          <a className="btn btn-ghost" href="/agents">
            Manage agents
          </a>
        }
      >
        <State loading={teams.loading} error={teams.error} onRetry={teams.reload}>
          {teams.data ? (
            <div className="grid grid-2">
              {teams.data.map((team) => (
                <Card key={team.id} title={team.name} subtitle={team.mission}>
                  <div className="kv" style={{ marginBottom: 14 }}>
                    <div>
                      <span>Focus</span>
                      <strong style={{ fontSize: 12.5 }}>{team.focus || '—'}</strong>
                    </div>
                    <div>
                      <span>People</span>
                      <strong>{team.members.length}</strong>
                    </div>
                  </div>
                  <ul className="listing">
                    {team.members.map((member) => (
                      <li key={member.id}>
                        <span className="listing-main">
                          <strong>{member.name}</strong>
                          <small>{member.title || member.subject}</small>
                        </span>
                        <StatusBadge status={member.status} />
                      </li>
                    ))}
                    {!team.members.length ? (
                      <li>
                        <span className="soft">No one assigned yet.</span>
                      </li>
                    ) : null}
                  </ul>
                </Card>
              ))}
            </div>
          ) : null}
        </State>

        <Card
          title="Provider coverage"
          subtitle="Every provider registered for the company. Agents pick a model from this list only."
        >
          <State loading={providers.loading} error={providers.error} onRetry={providers.reload}>
            {providers.data?.length ? (
              <ul className="listing">
                {providers.data.map((provider) => (
                  <li key={provider.id}>
                    <span className="listing-main">
                      <strong>{provider.name}</strong>
                      <small>
                        {provider.kind}
                        {provider.baseUrl ? ` · ${provider.baseUrl}` : ''}
                      </small>
                    </span>
                    <span className="row-actions">
                      <Badge tone={provider.keys.length ? 'good' : 'warn'}>
                        {provider.keys.length} key{provider.keys.length === 1 ? '' : 's'}
                      </Badge>
                      <Badge tone="neutral">{provider.models.length} models</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty">
                No providers yet.{' '}
                <a href="/providers" className="btn btn-ghost btn-sm">
                  Add the first provider
                </a>
              </div>
            )}
          </State>
        </Card>
      </Page>
    </Shell>
  );
}
