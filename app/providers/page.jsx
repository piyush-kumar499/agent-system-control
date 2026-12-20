'use client';

import { useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import LeaderKeysModal from '@/components/LeaderKeysModal';
import { Badge, Card, Field, Notice, Page, State, money, relativeTime, useApi } from '@/components/Ui';
import { company } from '@/lib/api';

const KINDS = [
  { value: 'openai', label: 'OpenAI-compatible' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'mock', label: 'Built-in simulator' },
];

function tokens(value) {
  const n = Number(value || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function ProviderBlock({ provider, cap, onChanged }) {
  const [keyDraft, setKeyDraft] = useState({ label: '', key: '', dailyTokenLimit: '' });
  const [modelDraft, setModelDraft] = useState({ modelId: '', inputUsdPerMtok: '', outputUsdPerMtok: '', modalities: 'text' });
  const [providerDraft, setProviderDraft] = useState({ kind: provider.kind, baseUrl: provider.baseUrl || '' });
  const [testDraft, setTestDraft] = useState({ modelId: '', prompt: '' });
  const [testResult, setTestResult] = useState(null);
  const [dailyLimit, setDailyLimit] = useState(String(provider.dailyTokenLimit || 0));
  const [keyLimits, setKeyLimits] = useState({});
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const imageModels = (provider.models || []).filter((model) =>
    String(model.modalities || '').toLowerCase().split(',').map((v) => v.trim()).includes('image'),
  );

  useEffect(() => {
    setProviderDraft({ kind: provider.kind, baseUrl: provider.baseUrl || '' });
  }, [provider.kind, provider.baseUrl]);

  useEffect(() => {
    setDailyLimit(String(provider.dailyTokenLimit || 0));
  }, [provider.dailyTokenLimit]);

  useEffect(() => {
    setKeyLimits(Object.fromEntries(provider.keys.map((key) => [key.id, String(key.dailyTokenLimit || 0)])));
  }, [provider.keys]);

  const capKey = (keyId) => (cap?.keys || []).find((key) => key.id === keyId);
  const capUsed = cap ? cap.used : 0;
  const capCapacity = cap?.capacity || 0;
  const capPct = capCapacity > 0 ? Math.min(100, Math.round((capUsed / capCapacity) * 100)) : 0;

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
      {/* Connection: kind + base URL (editable) */}
      <div className="inline-form" style={{ marginBottom: 14 }}>
        <Field label="Kind" hint="OpenAI-compatible or Google Gemini image models are supported.">
          <select
            value={providerDraft.kind}
            onChange={(e) => setProviderDraft({ ...providerDraft, kind: e.target.value })}
          >
            {KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Base URL"
          hint={
            providerDraft.kind === 'gemini'
              ? 'Default: https://generativelanguage.googleapis.com/v1beta'
              : 'OpenAI-compatible root ending at /v1 (or your image endpoint root).'
          }
        >
          <input
            value={providerDraft.baseUrl}
            onChange={(e) => setProviderDraft({ ...providerDraft, baseUrl: e.target.value })}
            placeholder={
              providerDraft.kind === 'gemini'
                ? 'https://generativelanguage.googleapis.com/v1beta'
                : 'https://api.openai.com/v1'
            }
          />
        </Field>
        <button
          type="button"
          className="btn btn-sm"
          disabled={
            busy === 'connection' ||
            (providerDraft.kind === provider.kind && String(providerDraft.baseUrl || '') === String(provider.baseUrl || ''))
          }
          onClick={() =>
            act('connection', async () => {
              await company.updateProvider(provider.id, {
                kind: providerDraft.kind,
                baseUrl: providerDraft.baseUrl.trim(),
              });
              return 'Connection saved';
            })
          }
        >
          {busy === 'connection' ? 'Saving…' : 'Save connection'}
        </button>
      </div>

      {/* Daily token budget */}
      <div className="token-limit-row">
        <Field
          label="Daily token limit per key"
          hint="Each key gets this many prompt + completion tokens per IST day. 0 = unlimited."
        >
          <div className="key-limit-inline">
            <input
              value={dailyLimit}
              onChange={(e) => setDailyLimit(e.target.value)}
              inputMode="numeric"
              placeholder="10000000"
            />
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              disabled={busy === 'limit' || String(provider.dailyTokenLimit || 0) === String(dailyLimit)}
              onClick={() =>
                act('limit', () =>
                  company
                    .updateProvider(provider.id, { dailyTokenLimit: Math.max(0, Math.round(Number(dailyLimit) || 0)) })
                    .then(() => 'Daily limit saved'),
                )
              }
            >
              Save limit
            </button>
          </div>
        </Field>
        {cap ? (
          <div className="cap-summary">
            <div className="cap-top">
              <strong>
                {tokens(cap.used)} / {cap.unlimited ? 'unlimited' : tokens(cap.capacity)} today
              </strong>
              <small>
                {cap.keys.length} key{cap.keys.length === 1 ? '' : 's'} · {cap.openKeys} open
                {cap.estimated ? ' · includes estimated counts (provider omitted usage)' : ''}
              </small>
            </div>
            {!cap.unlimited ? (
              <div className={`cap-bar${capPct >= 100 ? ' is-full' : capPct >= 80 ? ' is-warn' : ''}`}>
                <i style={{ width: `${capPct}%` }} />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Keys */}
      <h3 style={{ fontSize: 13, margin: '0 0 8px', letterSpacing: '-0.01em' }}>API keys</h3>
      {provider.keys.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Label</th>
                <th>State</th>
                <th>Tokens today</th>
                <th>Key limit / day</th>
                <th>In flight</th>
                <th>Errors</th>
                <th>Last used</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {provider.keys.map((key) => {
                const usage = capKey(key.id);
                return (
                  <tr key={key.id}>
                    <td>
                      <strong>{key.label || 'primary'}</strong>
                    </td>
                    <td>
                      {usage?.exhausted ? (
                        <Badge tone="bad">Daily limit</Badge>
                      ) : key.coolingDown ? (
                        <Badge tone="warn">Cooling down</Badge>
                      ) : key.status === 'active' ? (
                        <Badge tone="good">Active</Badge>
                      ) : (
                        <Badge tone="bad">{key.status}</Badge>
                      )}
                    </td>
                    <td className="soft">
                      {tokens(usage?.used || 0)}
                      {usage?.limit ? ` / ${tokens(usage.limit)}` : ''}
                      {usage?.estimated ? (
                        <>
                          {' '}
                          <Badge tone="neutral">≈ est.</Badge>
                        </>
                      ) : null}
                    </td>
                    <td>
                      <span className="key-limit-inline">
                        <input
                          value={keyLimits[key.id] ?? String(key.dailyTokenLimit || 0)}
                          onChange={(e) => setKeyLimits({ ...keyLimits, [key.id]: e.target.value })}
                          inputMode="numeric"
                        />
                        <button
                          type="button"
                          className="btn btn-quiet btn-sm"
                          disabled={busy === `kl-${key.id}`}
                          onClick={() =>
                            act(`kl-${key.id}`, () =>
                              company
                                .updateKey(provider.id, key.id, {
                                  dailyTokenLimit: Math.max(0, Math.round(Number(keyLimits[key.id]) || 0)),
                                })
                                .then(() => 'Key limit saved'),
                            )
                          }
                        >
                          Save
                        </button>
                      </span>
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
                );
              })}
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
        <Field label="Key limit / day" hint="Optional override; 0 inherits provider limit.">
          <input
            value={keyDraft.dailyTokenLimit}
            onChange={(e) => setKeyDraft({ ...keyDraft, dailyTokenLimit: e.target.value })}
            placeholder="0"
            inputMode="numeric"
          />
        </Field>
        <button
          type="button"
          className="btn btn-sm"
          disabled={!keyDraft.key || busy === 'key'}
          onClick={() =>
            act('key', async () => {
              await company.addKey(provider.id, {
                label: keyDraft.label,
                key: keyDraft.key,
                dailyTokenLimit: Math.max(0, Math.round(Number(keyDraft.dailyTokenLimit) || 0)),
              });
              setKeyDraft({ label: '', key: '', dailyTokenLimit: '' });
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
                <th>Modality</th>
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
                  <td>
                    {String(model.modalities || '')
                      .toLowerCase()
                      .split(',')
                      .map((v) => v.trim())
                      .filter(Boolean)
                      .map((modality) => (
                        <Badge key={modality} tone={modality === 'image' ? 'good' : 'neutral'}>
                          {modality}
                        </Badge>
                      ))}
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
        <Field label="Modality" hint="Mark image models so the Image Generation Team can use them.">
          <select
            value={modelDraft.modalities}
            onChange={(e) => setModelDraft({ ...modelDraft, modalities: e.target.value })}
          >
            <option value="text">Text / chat</option>
            <option value="image">Image generation</option>
            <option value="text,image">Text + image</option>
          </select>
        </Field>
        <button
          type="button"
          className="btn btn-sm"
          disabled={!modelDraft.modelId || busy === 'model'}
          onClick={() =>
            act('model', async () => {
              await company.createModel({ providerId: provider.id, ...modelDraft });
              setModelDraft({ modelId: '', inputUsdPerMtok: '', outputUsdPerMtok: '', modalities: 'text' });
              return 'Model added';
            })
          }
        >
          {busy === 'model' ? 'Adding…' : 'Add model'}
        </button>
      </div>

      {/* Image generation test — uses active key, never displays it */}
      {['openai', 'gemini'].includes(provider.kind) ? (
        <div style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: 13, margin: '0 0 8px', letterSpacing: '-0.01em' }}>Test image generation</h3>
          {imageModels.length ? (
            <div className="inline-form">
              <Field label="Image model">
                <select
                  value={testDraft.modelId || imageModels[0].modelId}
                  onChange={(e) => setTestDraft({ ...testDraft, modelId: e.target.value })}
                >
                  {imageModels.map((model) => (
                    <option key={model.id} value={model.modelId}>
                      {model.modelId}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Prompt (optional)">
                <input
                  value={testDraft.prompt}
                  onChange={(e) => setTestDraft({ ...testDraft, prompt: e.target.value })}
                  placeholder="A bright modern study desk, editorial illustration"
                />
              </Field>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                disabled={busy === 'test'}
                onClick={() =>
                  act('test', async () => {
                    setTestResult(null);
                    const result = await company.testImage({
                      providerId: provider.id,
                      modelId: testDraft.modelId || imageModels[0].modelId,
                      prompt: testDraft.prompt,
                    });
                    setTestResult(result);
                    return `Test image generated (${result.width || '?'}×${result.height || '?'}, ${result.elapsedMs}ms)`;
                  })
                }
              >
                {busy === 'test' ? 'Generating…' : 'Test image generation'}
              </button>
            </div>
          ) : (
            <p className="soft" style={{ fontSize: 12.5 }}>
              Add a model with the <strong>image</strong> modality above to enable image generation and testing.
            </p>
          )}
          {testResult?.url ? (
            <div style={{ marginTop: 10, maxWidth: 340 }}>
              <img
                src={testResult.url}
                alt="Image generation provider test"
                style={{ width: '100%', borderRadius: 10, display: 'block' }}
              />
              <p className="soft" style={{ fontSize: 12, marginTop: 6 }}>
                {testResult.provider} · {testResult.modelId} · {testResult.width || '?'}×{testResult.height || '?'} ·{' '}
                {testResult.elapsedMs}ms
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      <Notice tone="ok">{message}</Notice>
      <Notice tone="bad">{error}</Notice>
    </Card>
  );
}

export default function ProvidersPage() {
  const providers = useApi(() => company.providers(), []);
  const capacity = useApi(() => company.capacity(), []);
  const [draft, setDraft] = useState({ name: '', kind: 'openai', baseUrl: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [leaderOpen, setLeaderOpen] = useState(false);

  const refresh = async () => {
    await Promise.all([providers.reload(), capacity.reload()]);
  };
  const capFor = (provider) => (capacity.data?.providers || []).find((p) => p.id === provider.id);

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
      await refresh();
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
        actions={
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLeaderOpen(true)}>
            Leader keys
          </button>
        }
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
              <ProviderBlock key={provider.id} provider={provider} cap={capFor(provider)} onChanged={refresh} />
            ))
          ) : (
            <div className="empty">No providers yet. Add the first one above.</div>
          )}
        </State>
      </Page>
      <LeaderKeysModal open={leaderOpen} onClose={() => setLeaderOpen(false)} />
    </Shell>
  );
}
