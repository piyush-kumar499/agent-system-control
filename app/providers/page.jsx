'use client';

import { useEffect, useMemo, useState } from 'react';
import Shell from '@/components/Shell';
import LeaderKeysModal from '@/components/LeaderKeysModal';
import TestProviderModal from '@/components/TestProviderModal';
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

const NON_CHAT = /embed|whisper|tts|speech|dall-e|image|rerank|moderation|audio|transcribe|guard|safety/i;
const isChatModel = (model) => {
  if (!model || NON_CHAT.test(model.modelId || '')) return false;
  const modalities = String(model.modalities || 'text')
    .toLowerCase()
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return !modalities.length || modalities.includes('text');
};

function whenFuture(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return 'soon';
  if (ms < 60_000) return `in ${Math.ceil(ms / 1000)}s`;
  if (ms < 3_600_000) return `in ${Math.ceil(ms / 60_000)}m`;
  if (ms < 86_400_000) return `in ${Math.ceil(ms / 3_600_000)}h`;
  return `in ${Math.ceil(ms / 86_400_000)}d`;
}

const EVAL_TONE = { ok: 'good', degraded: 'warn', cooldown: 'warn', error: 'bad', pending: 'neutral' };
const EVAL_LABEL = { ok: 'OK', degraded: 'Degraded', cooldown: 'Cooldown', error: 'Error', pending: 'Pending' };

function EvaluationStatus({ evaluation }) {
  if (!evaluation) return <Badge tone="neutral">Not evaluated</Badge>;
  const label = EVAL_LABEL[evaluation.status] || evaluation.status;
  return (
    <>
      <Badge tone={EVAL_TONE[evaluation.status] || 'neutral'}>{label}</Badge>
      {evaluation.coolingDown && evaluation.cooldownUntil ? (
        <small className="soft" style={{ display: 'block', marginTop: 3 }}>
          retry {whenFuture(evaluation.cooldownUntil)}
        </small>
      ) : null}
    </>
  );
}

function ProviderBlock({ provider, cap, onChanged, onTestProvider }) {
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
  const chatModels = (provider.models || []).filter(isChatModel);
  const evaluatedCount = chatModels.filter((model) => model.evaluation).length;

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
            role="switch"
            aria-checked={Boolean(provider.paidEnabled)}
            className={`paid-switch${provider.paidEnabled ? ' is-on' : ''}`}
            disabled={busy === 'paid'}
            title={
              provider.paidEnabled
                ? 'Paid models are allowed on this provider. Click to allow free models only.'
                : 'Only free models are shown, evaluated and assigned. Click to also allow paid models.'
            }
            onClick={() =>
              act('paid', () =>
                company
                  .updateProvider(provider.id, { paidEnabled: !provider.paidEnabled })
                  .then(() => (provider.paidEnabled ? 'Paid models hidden — free models only' : 'Paid models allowed')),
              )
            }
          >
            <span className="paid-switch-track">
              <i />
            </span>
            <span>Paid</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onTestProvider?.({ kind: provider.kind, baseUrl: provider.baseUrl || '' })}
          >
            Test provider
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy === 'sync'}
            onClick={() =>
              act('sync', async () => {
                const result = await company.syncModels(provider.id);
                const hidden = Number(result.hiddenPaid || 0);
                return `Synced ${result.synced} models${hidden ? ` (${hidden} paid hidden)` : ''}`;
              })
            }
          >
            {busy === 'sync' ? 'Syncing…' : 'Fetch models'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy === 'eval-all' || !chatModels.length}
            title="Run the deterministic sub-manager probes on every chat model of this provider."
            onClick={() =>
              act('eval-all', async () => {
                const result = await company.runModelEvaluation({ providerId: provider.id });
                if (result?.assignment?.changed) {
                  return `Evaluated ${result.evaluated} model${result.evaluated === 1 ? '' : 's'}; ${result.assignment.changed} agent assignment${result.assignment.changed === 1 ? '' : 's'} updated`;
                }
                return `Evaluated ${result?.evaluated || 0} model${result?.evaluated === 1 ? '' : 's'}`;
              })
            }
          >
            {busy === 'eval-all' ? 'Evaluating…' : 'Re-evaluate'}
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
        {provider.hiddenPaidModels ? (
          <span className="soft" style={{ fontWeight: 400, marginLeft: 8 }}>
            {provider.hiddenPaidModels} paid hidden — turn on Paid to reveal
          </span>
        ) : null}
      </h3>
      {provider.models.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Billing</th>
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
                    <Badge tone={model.isPaid ? 'warn' : 'good'}>{model.isPaid ? 'Paid' : 'Free'}</Badge>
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
          {provider.hiddenPaidModels
            ? `All ${provider.hiddenPaidModels} registered model${provider.hiddenPaidModels === 1 ? ' is' : 's are'} paid and hidden. Turn on Paid to show them, or fetch models for free ones.`
            : 'No models registered. Use “Fetch models” or add one by hand below.'}
        </p>
      )}

      {/* Model quality — deterministic benchmarks run by the two sub-managers */}
      <h3 style={{ fontSize: 13, margin: '14px 0 8px', letterSpacing: '-0.01em' }}>
        Model quality ({evaluatedCount}/{chatModels.length} evaluated)
      </h3>
      <p className="soft" style={{ fontSize: 12, margin: '0 0 8px' }}>
        The sub-managers run 3 short deterministic probes per chat model using this provider&apos;s own keys. Manual
        re-evaluation also refreshes agent assignments and backups. 429/5xx responses enter a cooldown and retry later.
      </p>
      {chatModels.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Status</th>
                <th>Score</th>
                <th>Accuracy</th>
                <th>Latency</th>
                <th>Error rate</th>
                <th>Probes</th>
                <th>Last checked</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {chatModels.map((model) => {
                const evaluation = model.evaluation;
                return (
                  <tr key={`eval-${model.id}`}>
                    <td>
                      <strong className="mono" style={{ fontSize: 12 }}>
                        {model.modelId}
                      </strong>
                    </td>
                    <td>
                      <EvaluationStatus evaluation={evaluation} />
                      {evaluation?.lastError ? (
                        <small className="soft" style={{ display: 'block', marginTop: 3 }} title={evaluation.lastError}>
                          {String(evaluation.lastError).slice(0, 90)}
                        </small>
                      ) : null}
                    </td>
                    <td>
                      {evaluation ? (
                        <>
                          <strong>{Number(evaluation.score || 0).toFixed(1)}</strong>
                          <small className="soft"> / 100</small>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{evaluation ? `${Math.round(Number(evaluation.accuracy || 0) * 100)}%` : '—'}</td>
                    <td>{evaluation ? `${Math.round(Number(evaluation.avgLatencyMs || 0))}ms` : '—'}</td>
                    <td>{evaluation ? `${Math.round(Number(evaluation.errorRate || 0) * 100)}%` : '—'}</td>
                    <td>
                      {evaluation?.probes?.length ? (
                        <span title={(evaluation.probes || []).map((p) => `${p.label}: ${p.passed ? 'pass' : 'fail'}`).join('\n')}>
                          {(evaluation.probes || []).map((probe) => (
                            <Badge key={probe.id} tone={probe.passed ? 'good' : probe.error ? 'bad' : 'warn'}>
                              {probe.id === 'reasoning' ? 'math' : probe.id === 'json_schema' ? 'json' : 'extract'}
                            </Badge>
                          ))}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="soft">
                      {evaluation?.lastCheckedAt ? relativeTime(evaluation.lastCheckedAt) : '—'}
                      {evaluation?.nextRetryAt && evaluation.status !== 'ok' ? (
                        <small style={{ display: 'block' }}>next {whenFuture(evaluation.nextRetryAt)}</small>
                      ) : null}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        disabled={busy === `eval-${model.id}`}
                        onClick={() =>
                          act(`eval-${model.id}`, async () => {
                            const result = await company.runModelEvaluation({
                              providerId: provider.id,
                              modelId: model.modelId,
                            });
                            return `Re-evaluated ${model.modelId}: ${result?.evaluated ? 'done' : 'skipped'}`;
                          })
                        }
                      >
                        {busy === `eval-${model.id}` ? 'Evaluating…' : 'Re-evaluate'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="soft" style={{ fontSize: 12.5 }}>
          No chat models registered yet. Image models are left untouched by quality evaluation.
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
  const people = useApi(() => company.people(), []);
  const assignments = useApi(() => company.modelAssignments('?limit=12'), []);
  const [draft, setDraft] = useState({ name: '', kind: 'openai', baseUrl: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [leaderOpen, setLeaderOpen] = useState(false);
  const [testTarget, setTestTarget] = useState(null);
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignNotice, setAssignNotice] = useState(null);
  const [assignError, setAssignError] = useState(null);

  const refresh = async () => {
    await Promise.all([providers.reload(), capacity.reload(), people.reload(), assignments.reload()]);
  };
  const personName = (id) => (people.data || []).find((person) => person.id === id)?.name || id || '—';
  const runAssignments = async () => {
    setAssignBusy(true);
    setAssignNotice(null);
    setAssignError(null);
    try {
      const summary = await company.runModelAssignments({ reason: 'manual pass from providers page' });
      setAssignNotice(
        `Checked ${summary.candidates || 0} evaluated model${summary.candidates === 1 ? '' : 's'} — ${summary.changed || 0} changed, ${summary.kept || 0} kept, ${summary.pinned || 0} pinned, ${summary.blocked || 0} frozen.`,
      );
      await refresh();
    } catch (err) {
      setAssignError(err.message);
    } finally {
      setAssignBusy(false);
    }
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
          <span className="row-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setTestTarget({ kind: 'openai', baseUrl: '' })}
            >
              Test provider
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLeaderOpen(true)}>
              Leader keys
            </button>
          </span>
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
            <span className="stat-note">free by default · paid per provider</span>
          </div>
        </div>

        <Card
          title="Model assignment audit"
          subtitle="Sub-managers rank evaluated chat models and match stronger models to harder work. Manual pins and freezes always win."
          actions={
            <button type="button" className="btn btn-ghost btn-sm" onClick={runAssignments} disabled={assignBusy}>
              {assignBusy ? 'Running…' : 'Run assignment pass'}
            </button>
          }
        >
          <Notice>{assignNotice}</Notice>
          <Notice tone="bad">{assignError}</Notice>
          {assignments.data?.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Agent</th>
                    <th>Change</th>
                    <th>Difficulty</th>
                    <th>Score</th>
                    <th>Kind</th>
                    <th>Actor</th>
                  </tr>
                </thead>
                <tbody>
                  {assignments.data.map((entry) => (
                    <tr key={entry.id}>
                      <td className="soft">{relativeTime(entry.createdAt)}</td>
                      <td>{personName(entry.agentId)}</td>
                      <td>
                        <span className="mono" style={{ fontSize: 12 }}>
                          {entry.fromModelId || '—'} → {entry.toModelId}
                        </span>
                      </td>
                      <td>{entry.difficulty ? Number(entry.difficulty).toFixed(2) : '—'}</td>
                      <td>{entry.score ? Number(entry.score).toFixed(1) : '—'}</td>
                      <td>
                        <Badge tone={entry.kind === 'manual' ? 'warn' : 'neutral'}>{entry.kind}</Badge>
                      </td>
                      <td className="soft">{entry.actor || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="soft" style={{ fontSize: 12.5, margin: 0 }}>
              No model assignments recorded yet.
            </p>
          )}
        </Card>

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
              <ProviderBlock
                key={provider.id}
                provider={provider}
                cap={capFor(provider)}
                onChanged={refresh}
                onTestProvider={setTestTarget}
              />
            ))
          ) : (
            <div className="empty">No providers yet. Add the first one above.</div>
          )}
        </State>
      </Page>
      <LeaderKeysModal open={leaderOpen} onClose={() => setLeaderOpen(false)} />
      <TestProviderModal open={Boolean(testTarget)} initial={testTarget} onClose={() => setTestTarget(null)} />
    </Shell>
  );
}
