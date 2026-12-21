'use client';

import { useEffect, useState } from 'react';
import { Badge, Collapsible, Field, Notice, State, relativeTime } from '@/components/Ui';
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

  useEffect(() => {
    setFetched(null);
    setError(null);
    setMessage(null);
  }, [provider.id]);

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
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head">
        <div>
          <h3 style={{ margin: 0, fontSize: 15 }}>
            <span className="soft" style={{ marginRight: 8 }}>#{index + 1}</span>
            {provider.name}
          </h3>
          <p className="soft" style={{ margin: '3px 0 0', fontSize: 12 }}>
            {imageKindLabel(provider.kind)}
            {provider.baseUrl ? ` · ${provider.baseUrl}` : ''}
            {cloudflare && provider.accountId ? ` · account ${provider.accountId}` : ''}
          </p>
        </div>
        <div className="row-actions">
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
          >
            ↑
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={index === total - 1 || busy === 'move'}
            onClick={() => onMove(provider.id, 1)}
            title="Move later in the fallback chain"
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
          >
            Test
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            disabled={busy === 'delete'}
            onClick={() => act('delete', () => company.deleteImageProvider(provider.id).then(() => 'Provider removed'))}
          >
            Remove
          </button>
        </div>
      </div>

      <div className="card-body">
        <Collapsible
          title="API keys"
          meta={`${provider.keys.length}`}
          hint={provider.keys.length ? `${provider.keys.filter((k) => !k.coolingDown).length} ready` : 'none yet'}
          defaultOpen={!provider.keys.length}
        >
          {provider.keys.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Label</th>
                    <th>Status</th>
                    <th>Last used</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {provider.keys.map((key) => (
                    <tr key={key.id}>
                      <td>{key.label || 'key'}</td>
                      <td>
                        {key.coolingDown ? (
                          <Badge tone="warn">cooldown {whenFuture(key.cooldownUntil)}</Badge>
                        ) : (
                          <Badge tone="good">ready</Badge>
                        )}
                        {key.lastError ? (
                          <small className="soft" style={{ display: 'block', marginTop: 3 }} title={key.lastError}>
                            {String(key.lastError).slice(0, 70)}
                          </small>
                        ) : null}
                      </td>
                      <td className="soft">{key.lastUsedAt ? relativeTime(key.lastUsedAt) : '—'}</td>
                      <td>
                        <span className="row-actions">
                          <button
                            type="button"
                            className="btn btn-quiet btn-sm"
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
                            className="btn btn-quiet btn-sm"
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
            <p className="soft" style={{ fontSize: 12.5 }}>No keys yet — image requests will skip this provider.</p>
          )}

          <div className="inline-form" style={{ marginTop: 10 }}>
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
              className="btn btn-sm"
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

        <Collapsible
          title="Models"
          meta={`${provider.models.length}`}
          hint="fallback order: providers → models → keys"
          defaultOpen={!provider.models.length}
        >
          {/* Manual entry sits first so it is always reachable. */}
          <div className="inline-form" style={{ marginBottom: 12 }}>
            <Field label="Model id" hint={cloudflare ? 'cf/… is normalized to @cf/…' : undefined}>
              <input
                value={modelDraft.modelId}
                onChange={(e) => setModelDraft({ ...modelDraft, modelId: e.target.value })}
                placeholder={cloudflare ? '@cf/black-forest-labs/flux-1-schnell' : 'gpt-image-1'}
              />
            </Field>
            <Field label="Label (optional)">
              <input
                value={modelDraft.label}
                onChange={(e) => setModelDraft({ ...modelDraft, label: e.target.value })}
                placeholder="FLUX schnell"
              />
            </Field>
            <label className="inline-check" style={{ alignSelf: 'end', marginBottom: 6 }}>
              <input
                type="checkbox"
                checked={modelDraft.isPaid}
                onChange={(e) => setModelDraft({ ...modelDraft, isPaid: e.target.checked })}
              />
              <span>Paid</span>
            </label>
            <button
              type="button"
              className="btn btn-sm"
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
              <p className="soft" style={{ fontSize: 12, margin: '0 0 5px' }}>
                Fetched from Cloudflare ({pendingFetched.length} available
                {fetched.length !== pendingFetched.length ? `, ${fetched.length - pendingFetched.length} already added` : ''}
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
                          className="btn btn-quiet btn-sm"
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
                <p className="soft" style={{ fontSize: 12, margin: 0 }}>Every fetched model is already added.</p>
              )}
            </div>
          ) : null}

          {provider.models.length ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>Billing</th>
                    <th>Source</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {provider.models.map((model) => (
                    <tr key={model.id}>
                      <td>
                        <strong className="mono" style={{ fontSize: 12 }}>{model.modelId}</strong>
                        {model.label && model.label !== model.modelId ? (
                          <small className="soft" style={{ display: 'block' }}>{model.label}</small>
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
                          className="btn btn-quiet btn-sm"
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
            <p className="soft" style={{ fontSize: 12.5 }}>
              No models yet. Type an id above, fetch the catalogue, or use a preset.
            </p>
          )}

          {cloudflare ? (
            <div style={{ marginTop: 10 }}>
              <p className="soft" style={{ fontSize: 12, margin: '0 0 5px' }}>Presets</p>
              <div className="row-actions">
                {CLOUDFLARE_PRESETS.filter(
                  (preset) => !provider.models.some((model) => model.modelId === preset.modelId),
                ).map((preset) => (
                  <button
                    key={preset.modelId}
                    type="button"
                    className="btn btn-quiet btn-sm"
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

        <Notice tone="ok">{message}</Notice>
        <Notice tone="bad">{error}</Notice>
      </div>
    </div>
  );
}
