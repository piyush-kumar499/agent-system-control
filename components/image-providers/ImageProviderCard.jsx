'use client';

import { useEffect, useState } from 'react';
import { Badge, Collapsible, Field, Notice, relativeTime } from '@/components/Ui';
import { company } from '@/lib/api';

export const IMAGE_KINDS = [
  { value: 'openai', label: 'OpenAI-compatible' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'cloudflare', label: 'Cloudflare Workers AI' },
];

export const CLOUDFLARE_PRESETS = [
  { modelId: '@cf/black-forest-labs/flux-1-schnell', label: 'FLUX.1 schnell (fast)' },
  { modelId: '@cf/black-forest-labs/flux-2-dev', label: 'FLUX.2 dev' },
  { modelId: '@cf/black-forest-labs/flux-2-klein-4b', label: 'FLUX.2 klein 4B' },
  { modelId: '@cf/black-forest-labs/flux-2-klein-9b', label: 'FLUX.2 klein 9B' },
  { modelId: '@cf/bytedance/stable-diffusion-xl-lightning', label: 'SDXL Lightning' },
  { modelId: '@cf/stabilityai/stable-diffusion-xl-base-1.0', label: 'SDXL base 1.0' },
  { modelId: '@cf/lykon/dreamshaper-8-lcm', label: 'Dreamshaper 8 LCM' },
];

export function imageKindLabel(kind) {
  return IMAGE_KINDS.find((item) => item.value === kind)?.label || kind;
}

export function normalizeCloudflare(value) {
  const id = String(value || '').trim();
  if (!id) return '';
  if (/^@?cf\//i.test(id)) return id.replace(/^@?cf\//i, '@cf/');
  return /^@/.test(id) ? id : `@cf/${id}`;
}

export function maskAccountId(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (text.length <= 4) return '••••';
  return `••••••${text.slice(-4)}`;
}

function formatInt(value) {
  const digits = String(value ?? '').replace(/[^\d]/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('en-US');
}

function whenFuture(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return 'now';
  if (ms < 60_000) return `in ${Math.ceil(ms / 1000)}s`;
  return `in ${Math.ceil(ms / 60_000)}m`;
}

export default function ImageProviderCard({ provider, index, total, onChanged, onMove, onTest }) {
  const [keyDraft, setKeyDraft] = useState({ label: '', key: '' });
  const [modelDraft, setModelDraft] = useState({ modelId: '', label: '', isPaid: false });
  const [fetched, setFetched] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [limitDraft, setLimitDraft] = useState(String(provider.dailyLimit || 0));

  useEffect(() => {
    setFetched(null);
    setError(null);
    setMessage(null);
    setEditOpen(false);
  }, [provider.id]);

  useEffect(() => {
    setLimitDraft(String(provider.dailyLimit || 0));
  }, [provider.dailyLimit]);

  const act = async (name, fn) => {
    setBusy(name);
    setMessage(null);
    setError(null);
    try {
      const result = await fn();
      setMessage(typeof result === 'string' ? result : 'Saved');
      await onChanged();
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy('');
    }
  };

  const cloudflare = provider.kind === 'cloudflare';
  const readyKeys =
    typeof provider.openKeys === 'number'
      ? provider.openKeys
      : provider.keys.filter((key) => !key.coolingDown && !key.exhausted).length;
  const capUsed = Number(provider.used || 0);
  const capCapacity = Number(provider.capacity || 0);
  const capUnlimited = Boolean(provider.unlimited);
  const capPct = capCapacity > 0 ? Math.min(100, Math.round((capUsed / capCapacity) * 100)) : 0;

  /** List the live catalogue only. Nothing is stored until a row is clicked. */
  const fetchModels = () =>
    act('fetch', async () => {
      const result = await company.fetchImageModels({
        providerId: provider.id,
        accountId: provider.accountId,
        baseUrl: provider.baseUrl,
        apiKey: keyDraft.key,
      });
      const models = Array.isArray(result?.models) ? result.models : [];
      setFetched(models);
      if (!models.length) throw new Error('Cloudflare returned no text-to-image models');
      return `Found ${models.length} model${models.length === 1 ? '' : 's'}`;
    });

  const addModel = (modelId, label, source = 'manual') =>
    act(`add-${modelId}`, async () => {
      await company.addImageModel(provider.id, { modelId, label, source });
      setModelDraft({ modelId: '', label: '', isPaid: false });
      return `${modelId} added`;
    });

  const pendingFetched = (fetched || []).filter(
    (entry) => !provider.models.some((model) => model.modelId === entry.modelId),
  );

  return (
    <article className="prov-card">
      <header className="prov-card-head prov-img-head">
        <div className="prov-card-ident">
          <div className="prov-card-title-row">
            <span className="prov-img-order">#{index + 1}</span>
            <h2>{provider.name}</h2>
            <Badge tone={provider.keys.length ? (readyKeys ? 'good' : 'warn') : 'warn'}>
              {provider.keys.length} key{provider.keys.length === 1 ? '' : 's'} · {readyKeys} ready
            </Badge>
            {provider.paidEnabled ? <Badge tone="warn">Paid allowed</Badge> : null}
          </div>
          <p className="prov-card-meta">
            <span>{imageKindLabel(provider.kind)}</span>
            {provider.baseUrl ? <span>{provider.baseUrl}</span> : null}
            {cloudflare && provider.accountId ? (
              <span title={`Account ID: ${provider.accountId}`}>
                account <span className="prov-account-id">{maskAccountId(provider.accountId)}</span>
              </span>
            ) : null}
          </p>
          {!readyKeys ? (
            <div className="prov-key-warning" role="status">
              <strong>No usable key</strong>
              <span>
                {provider.keys.length
                  ? 'Every key is cooling down or at its daily limit. Image requests skip this provider until a key is ready.'
                  : 'Add an API key below — image requests skip this provider without one.'}
              </span>
            </div>
          ) : null}
        </div>
        <div className="prov-card-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm prov-edit-toggle"
            aria-expanded={editOpen}
            title="Edit daily image limit"
            onClick={() => setEditOpen((value) => !value)}
          >
            {editOpen ? 'Close edit' : 'Edit'}
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(provider.paidEnabled)}
            className={`paid-switch${provider.paidEnabled ? ' is-on' : ''}`}
            disabled={busy === 'paid'}
            title={
              provider.paidEnabled
                ? 'Paid image models are allowed. Click to show free models only.'
                : 'Only free image models are used. Click to also allow paid ones.'
            }
            onClick={() =>
              act('paid', () =>
                company
                  .updateImageProvider(provider.id, { paidEnabled: !provider.paidEnabled })
                  .then(() => (provider.paidEnabled ? 'Paid models hidden' : 'Paid models allowed')),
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
            disabled={index === 0 || busy === 'move'}
            onClick={() => onMove(provider.id, -1)}
            title="Move earlier in the fallback chain"
            aria-label={`Move ${provider.name} earlier in the fallback chain`}
          >
            ↑
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={index === total - 1 || busy === 'move'}
            onClick={() => onMove(provider.id, 1)}
            title="Move later in the fallback chain"
            aria-label={`Move ${provider.name} later in the fallback chain`}
          >
            ↓
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              onTest({
                kind: provider.kind,
                baseUrl: provider.baseUrl,
                accountId: provider.accountId,
                modelId: provider.models[0]?.modelId || '',
              })
            }
            title={`Test ${provider.name} with its first image model`}
          >
            Test this provider
          </button>
          <span className="prov-danger-action">
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={busy === 'delete'}
              onClick={() => act('delete', () => company.deleteImageProvider(provider.id).then(() => 'Provider removed'))}
            >
              Remove
            </button>
          </span>
        </div>
      </header>

      <div className="prov-card-body">
        {editOpen ? (
          <div className="prov-edit-panel">
            <div className="prov-edit-head">Daily image limit</div>
            <div className="prov-limit-row">
              <Field
                label="Daily image limit per key"
                hint="Maximum image generations per key per IST day. 0 = unlimited."
              >
                <div className="prov-inline-control">
                  <input
                    value={formatInt(limitDraft)}
                    onChange={(e) => setLimitDraft(e.target.value.replace(/[^\d]/g, ''))}
                    inputMode="numeric"
                    placeholder="e.g. 100"
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy === 'limit' || String(provider.dailyLimit || 0) === String(limitDraft)}
                    onClick={() =>
                      act('limit', () =>
                        company
                          .updateImageProvider(provider.id, {
                            dailyLimit: Math.max(0, Math.round(Number(limitDraft) || 0)),
                          })
                          .then(() => 'Daily limit saved'),
                      )
                    }
                  >
                    Save limit
                  </button>
                </div>
              </Field>
            </div>
          </div>
        ) : null}

        <div className="prov-cap-row">
          <div className="cap-summary">
            <div className="cap-top">
              <strong>
                {formatInt(capUsed)} / {capUnlimited ? 'unlimited' : formatInt(capCapacity)} image
                {capCapacity === 1 ? '' : 's'} today
              </strong>
              <small>
                {provider.keys.length} key{provider.keys.length === 1 ? '' : 's'} · {readyKeys} open
              </small>
            </div>
            <div className={`cap-bar${!capUnlimited && capPct >= 100 ? ' is-full' : !capUnlimited && capPct >= 80 ? ' is-warn' : ''}${capUnlimited ? ' is-unlimited' : ''}`}>
              <i style={{ width: `${capUnlimited ? 100 : capPct}%` }} />
            </div>
          </div>
        </div>

        <div className="prov-sections">
          <Collapsible
            title="API keys"
            meta={`${provider.keys.length}`}
            hint={provider.keys.length ? `${readyKeys} ready` : 'none yet'}
          >
            {provider.keys.length ? (
              <div className="table-wrap prov-table-wrap">
                <table className="prov-table prov-img-table">
                  <thead>
                    <tr>
                      <th>Label</th>
                      <th>Status</th>
                      <th>Last used</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {provider.keys.map((key) => (
                      <tr key={key.id}>
                        <td>{key.label || 'key'}</td>
                        <td>
                          {key.exhausted ? (
                            <Badge tone="warn">Daily limit</Badge>
                          ) : key.coolingDown ? (
                            <Badge tone="warn">cooldown {whenFuture(key.cooldownUntil)}</Badge>
                          ) : (
                            <Badge tone="good">ready</Badge>
                          )}
                          {key.lastError ? (
                            <small className="prov-key-error" title={key.lastError}>
                              {String(key.lastError).slice(0, 70)}
                            </small>
                          ) : null}
                        </td>
                        <td className="soft">{key.lastUsedAt ? relativeTime(key.lastUsedAt) : '—'}</td>
                        <td>
                          <span className="row-actions prov-row-actions">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() =>
                                act(`reset-${key.id}`, () =>
                                  company.resetImageKey(provider.id, key.id).then(() => 'Key reset'),
                                )
                              }
                            >
                              Reset
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() =>
                                act(`del-${key.id}`, () =>
                                  company.deleteImageKey(provider.id, key.id).then(() => 'Key removed'),
                                )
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
              <p className="prov-empty-note">No keys yet — image requests will skip this provider.</p>
            )}

            <div className="inline-form prov-inline-form" style={{ marginTop: 12 }}>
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
                  placeholder={cloudflare ? 'Cloudflare API token' : 'sk-…'}
                  autoComplete="off"
                />
              </Field>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!keyDraft.key || busy === 'key'}
                onClick={() =>
                  act('key', async () => {
                    await company.addImageKey(provider.id, keyDraft);
                    setKeyDraft({ label: '', key: '' });
                    return 'Key added';
                  })
                }
              >
                {busy === 'key' ? 'Adding…' : 'Add key'}
              </button>
            </div>
          </Collapsible>

          <Collapsible title="Models" meta={`${provider.models.length}`} hint="fallback order: providers → models → keys">
            {/* Manual entry sits first so it is always reachable. */}
            <div className="inline-form prov-inline-form" style={{ marginBottom: 12 }}>
              <Field label="Model id" hint={cloudflare ? 'cf/… is normalized to @cf/…' : undefined}>
                <input
                  value={modelDraft.modelId}
                  onChange={(e) => setModelDraft({ ...modelDraft, modelId: e.target.value })}
                  placeholder={cloudflare ? 'e.g. @cf/black-forest-labs/flux-1-schnell' : 'e.g. gpt-image-1'}
                />
              </Field>
              <Field label="Label (optional)">
                <input
                  value={modelDraft.label}
                  onChange={(e) => setModelDraft({ ...modelDraft, label: e.target.value })}
                  placeholder="e.g. FLUX schnell"
                />
              </Field>
              <label className="inline-check prov-check-bottom">
                <input
                  type="checkbox"
                  checked={modelDraft.isPaid}
                  onChange={(e) => setModelDraft({ ...modelDraft, isPaid: e.target.checked })}
                />
                <span>Paid</span>
              </label>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!modelDraft.modelId || busy.startsWith('add-')}
                onClick={() =>
                  addModel(
                    cloudflare ? normalizeCloudflare(modelDraft.modelId) : modelDraft.modelId.trim(),
                    modelDraft.label,
                  )
                }
              >
                Add model
              </button>
              {cloudflare ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy === 'fetch'}
                  title="List this provider's models using its stored key. Nothing is saved until you pick one."
                  onClick={fetchModels}
                >
                  {busy === 'fetch' ? 'Fetching…' : 'Fetch models'}
                </button>
              ) : null}
            </div>

            {fetched !== null ? (
              <div style={{ marginBottom: 12 }}>
                <p className="prov-list-label">
                  Fetched from Cloudflare ({pendingFetched.length} available
                  {fetched.length !== pendingFetched.length
                    ? `, ${fetched.length - pendingFetched.length} already added`
                    : ''}
                  ) — click one to add it.
                </p>
                {pendingFetched.length ? (
                  <div className="fetch-list">
                    {pendingFetched.slice(0, 40).map((entry) => (
                      <div key={entry.modelId} className="fetch-row">
                        <span className="fetch-row-name">
                          <strong>{entry.modelId.replace('@cf/', '')}</strong>
                          {entry.label && entry.label !== entry.modelId ? <small>{entry.label}</small> : null}
                        </span>
                        <span className="row-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy === `add-${entry.modelId}`}
                            onClick={() => addModel(entry.modelId, entry.label, 'fetched')}
                          >
                            {busy === `add-${entry.modelId}` ? 'Adding…' : '+ Add'}
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="prov-empty-note">Every fetched model is already added.</p>
                )}
              </div>
            ) : null}

            {provider.models.length ? (
              <div className="table-wrap prov-table-wrap">
                <table className="prov-table prov-img-table">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th>Billing</th>
                      <th>Source</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {provider.models.map((model) => (
                      <tr key={model.id}>
                        <td>
                          <strong className="mono prov-model-name">{model.modelId}</strong>
                          {model.label && model.label !== model.modelId ? (
                            <small className="prov-model-sub">{model.label}</small>
                          ) : null}
                        </td>
                        <td>
                          <label className="inline-check" title="Mark this image model as paid">
                            <input
                              type="checkbox"
                              checked={Boolean(model.isPaid)}
                              onChange={(e) =>
                                act(`paid-${model.id}`, () =>
                                  company
                                    .updateImageModel(provider.id, model.id, { isPaid: e.target.checked })
                                    .then(() => (e.target.checked ? 'Marked paid' : 'Marked free')),
                                )
                              }
                            />
                            <span>{model.isPaid ? 'Paid' : 'Free'}</span>
                          </label>
                        </td>
                        <td className="soft">{model.source}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() =>
                              act(`m-${model.id}`, () =>
                                company.deleteImageModel(provider.id, model.id).then(() => 'Model removed'),
                              )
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
              <p className="prov-empty-note">
                No models yet. Type an id above, fetch the catalogue, or use a preset.
              </p>
            )}

            {cloudflare ? (
              <div style={{ marginTop: 11 }}>
                <p className="prov-list-label">Presets</p>
                <div className="preset-row">
                  {CLOUDFLARE_PRESETS.filter(
                    (preset) => !provider.models.some((model) => model.modelId === preset.modelId),
                  ).map((preset) => (
                    <button
                      key={preset.modelId}
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy === `add-${preset.modelId}`}
                      onClick={() => addModel(preset.modelId, preset.label, 'preset')}
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </Collapsible>
        </div>

        <Notice tone="ok">{message}</Notice>
        <Notice tone="bad">{error}</Notice>
      </div>
    </article>
  );
}
