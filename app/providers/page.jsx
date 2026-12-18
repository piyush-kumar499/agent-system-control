'use client';

import { useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import { Badge, Card, Field, Notice, Page, State, money, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

const KINDS = [
  { value: 'openai', label: 'OpenAI-compatible' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'mock', label: 'Built-in simulator' },
];

function ProviderBlock({ provider, onChanged }) {
  const [keyDraft, setKeyDraft] = useState({ label: '', key: '' });
  const [modelDraft, setModelDraft] = useState({ modelId: '', inputUsdPerMtok: '', outputUsdPerMtok: '' });
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const act = async (name, fn) => {
    setBusy(name);
    setMessage(null);
    setError(null);
    try {
      const result = await fn();
      setMessage(typeof result === 'string' ? result : 'Saved');
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <Card
      title={provider.name}
      subtitle={`${provider.kind}${provider.baseUrl ? ` · ${provider.baseUrl}` : ''}`}
      actions={
        <span className="row-actions">
          <Badge tone={provider.keys.length ? 'good' : 'warn'}>
            {provider.keys.length} key{provider.keys.length === 1 ? '' : 's'}
          </Badge>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy === 'sync'}
            onClick={() =>
              act('sync', async () => {
                const result = await company.syncModels(provider.id);
                return `Synced ${result.synced} models`;
              })
            }
          >
            {busy === 'sync' ? 'Syncing…' : 'Fetch models'}
          </button>
        </span>
      }
    >
      {/* Keys */}
      <h3 style={{ fontSize: 13, margin: '0 0 8px', letterSpacing: '-0.01em' }}>API keys</h3>
      {provider.keys.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Label</th>
                <th>State</th>
                <th>In flight</th>
                <th>Errors</th>
                <th>Last used</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {provider.keys.map((key) => (
                <tr key={key.id}>
                  <td>
                    <strong>{key.label || 'primary'}</strong>
                  </td>
                  <td>
                    {key.coolingDown ? (
                      <Badge tone="warn">Cooling down</Badge>
                    ) : key.status === 'active' ? (
                      <Badge tone="good">Active</Badge>
                    ) : (
                      <Badge tone="bad">{key.status}</Badge>
                    )}
                  </td>
                  <td>{key.inFlight}</td>
                  <td>{key.errorCount}</td>
                  <td className="soft">{relativeTime(key.lastUsedAt)}</td>
                  <td>
                    <span className="row-actions">
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        onClick={() => act(`reset-${key.id}`, () => company.resetKey(provider.id, key.id).then(() => 'Reset'))}
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() =>
                          act(`del-${key.id}`, () => company.deleteKey(provider.id, key.id).then(() => 'Key removed'))
                        }
                      >
                        Remove
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="soft" style={{ fontSize: 12.5 }}>
          No keys yet. Requests for this provider will fail until a key is added.
        </p>
      )}

      <div className="inline-form" style={{ marginTop: 12 }}>
        <Field label="Label">
          <input
            value={keyDraft.label}
            onChange={(e) => setKeyDraft({ ...keyDraft, label: e.target.value })}
            placeholder="primary"
          />
        </Field>
        <Field label="API key">
          <input
            type="password"
            value={keyDraft.key}
            onChange={(e) => setKeyDraft({ ...keyDraft, key: e.target.value })}
            placeholder="sk-…"
            autoComplete="off"
          />
        </Field>
        <button
          type="button"
          className="btn btn-sm"
          disabled={!keyDraft.key || busy === 'key'}
          onClick={() =>
            act('key', async () => {
              await company.addKey(provider.id, keyDraft);
              setKeyDraft({ label: '', key: '' });
              return 'Key added — it rotates automatically';
            })
          }
        >
          {busy === 'key' ? 'Adding…' : 'Add key'}
        </button>
      </div>

      <hr className="divider" />

      {/* Models */}
      <h3 style={{ fontSize: 13, margin: '0 0 8px', letterSpacing: '-0.01em' }}>
        Models ({provider.models.length})
      </h3>
      {provider.models.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Input / 1M</th>
                <th>Output / 1M</th>
                <th>Source</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {provider.models.map((model) => (
                <tr key={model.id}>
                  <td>
                    <strong className="mono" style={{ fontSize: 12 }}>
                      {model.modelId}
                    </strong>
                  </td>
                  <td>{model.inputUsdPerMtok != null ? money(model.inputUsdPerMtok, 3) : '—'}</td>
                  <td>{model.outputUsdPerMtok != null ? money(model.outputUsdPerMtok, 3) : '—'}</td>
                  <td className="soft">{model.source}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-quiet btn-sm"
                      onClick={() =>
                        act(`m-${model.id}`, () => company.deleteModel(model.id).then(() => 'Model removed'))
                      }
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="soft" style={{ fontSize: 12.5 }}>
          No models registered. Use “Fetch models” or add one by hand below.
        </p>
      )}

      <div className="inline-form" style={{ marginTop: 12 }}>
        <Field label="Model id">
          <input
            value={modelDraft.modelId}
            onChange={(e) => setModelDraft({ ...modelDraft, modelId: e.target.value })}
            placeholder="gpt-4o-mini"
          />
        </Field>
        <Field label="Input $/1M">
          <input
            value={modelDraft.inputUsdPerMtok}
            onChange={(e) => setModelDraft({ ...modelDraft, inputUsdPerMtok: e.target.value })}
            placeholder="0.15"
          />
        </Field>
        <Field label="Output $/1M">
          <input
            value={modelDraft.outputUsdPerMtok}
            onChange={(e) => setModelDraft({ ...modelDraft, outputUsdPerMtok: e.target.value })}
            placeholder="0.60"
          />
        </Field>
        <button
          type="button"
          className="btn btn-sm"
          disabled={!modelDraft.modelId || busy === 'model'}
          onClick={() =>
            act('model', async () => {
              await company.createModel({ providerId: provider.id, ...modelDraft });
              setModelDraft({ modelId: '', inputUsdPerMtok: '', outputUsdPerMtok: '' });
              return 'Model added';
            })
          }
        >
          {busy === 'model' ? 'Adding…' : 'Add model'}
        </button>
      </div>

      <Notice tone="ok">{message}</Notice>
      <Notice tone="bad">{error}</Notice>
    </Card>
  );
}

export default function ProvidersPage() {
  const providers = useApi(() => company.providers(), []);
  const [draft, setDraft] = useState({ name: '', kind: 'openai', baseUrl: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const totalKeys = useMemo(
    () => (providers.data || []).reduce((sum, p) => sum + p.keys.length, 0),
    [providers.data],
  );
  const totalModels = useMemo(
    () => (providers.data || []).reduce((sum, p) => sum + p.models.length, 0),
    [providers.data],
  );

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await company.createProvider(draft);
      setDraft({ name: '', kind: 'openai', baseUrl: '', notes: '' });
      await providers.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell pathname="/providers">
      <Page
        eyebrow="Setup"
        title="Providers &amp; models"
        subtitle="Any provider is a row, not a code path. Add an OpenAI-compatible endpoint with its own base URL and it works immediately."
      >
        <div className="grid grid-3" style={{ marginBottom: 18 }}>
          <div className="card stat-card">
            <span className="stat-label">Providers</span>
            <strong className="stat">{(providers.data || []).length}</strong>
          </div>
          <div className="card stat-card">
            <span className="stat-label">API keys</span>
            <strong className="stat">{totalKeys}</strong>
            <span className="stat-note">rotated, one request per key</span>
          </div>
          <div className="card stat-card">
            <span className="stat-label">Models</span>
            <strong className="stat">{totalModels}</strong>
            <span className="stat-note">selectable by agents and leaders</span>
          </div>
        </div>

        <Card title="Add a provider" subtitle="Name it whatever the vendor is called.">
          <div className="form-grid">
            <Field label="Name">
              <input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="OpenRouter, Groq, DeepSeek, tokenrouter…"
              />
            </Field>
            <Field label="Type">
              <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
                {KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Base URL" hint="Ends at /v1 for OpenAI-compatible providers.">
              <input
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder="https://openrouter.ai/api/v1"
              />
            </Field>
          </div>
          <div className="row-actions">
            <button type="button" className="btn" onClick={create} disabled={!draft.name || busy}>
              {busy ? 'Adding…' : 'Add provider'}
            </button>
            {error ? <small className="error">{error}</small> : null}
          </div>
        </Card>

        <State loading={providers.loading} error={providers.error} onRetry={providers.reload}>
          {providers.data?.length ? (
            providers.data.map((provider) => (
              <ProviderBlock key={provider.id} provider={provider} onChanged={providers.reload} />
            ))
          ) : (
            <div className="empty">No providers yet. Add the first one above.</div>
          )}
        </State>
      </Page>
    </Shell>
  );
}
