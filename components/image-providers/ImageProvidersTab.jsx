'use client';

import { useMemo, useState } from 'react';
import { Card, Field, Notice, State, useApi } from '@/components/Ui';
import { company } from '@/lib/api';
import ImageProviderCard, { IMAGE_KINDS } from './ImageProviderCard';

const EMPTY = { name: '', kind: 'openai', baseUrl: '', accountId: '', notes: '' };

function defaultBaseUrl(kind) {
  if (kind === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta';
  if (kind === 'cloudflare') return '';
  return 'https://api.openai.com/v1';
}

export default function ImageProvidersTab({ onTest }) {
  const providers = useApi(() => company.imageProviders(), []);
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const refresh = () => providers.reload();

  const totalKeys = useMemo(
    () => (providers.data || []).reduce((sum, provider) => sum + provider.keys.length, 0),
    [providers.data],
  );
  const totalModels = useMemo(
    () => (providers.data || []).reduce((sum, provider) => sum + provider.models.length, 0),
    [providers.data],
  );

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await company.createImageProvider(draft);
      setDraft(EMPTY);
      await refresh();
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const move = async (id, direction) => {
    const list = [...(providers.data || [])];
    const index = list.findIndex((provider) => provider.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return;
    const [item] = list.splice(index, 1);
    list.splice(target, 0, item);
    try {
      await company.reorderImageProviders(list.map((provider) => provider.id));
      await refresh();
    } catch (err) {
      setError(err.message || String(err));
    }
  };

  const cloudflare = draft.kind === 'cloudflare';

  return (
    <>
      <div className="grid grid-3" style={{ marginBottom: 18 }}>
        <div className="card stat-card">
          <span className="stat-label">Image providers</span>
          <strong className="stat">{(providers.data || []).length}</strong>
        </div>
        <div className="card stat-card">
          <span className="stat-label">Image keys</span>
          <strong className="stat">{totalKeys}</strong>
          <span className="stat-note">separate from chat keys</span>
        </div>
        <div className="card stat-card">
          <span className="stat-label">Image models</span>
          <strong className="stat">{totalModels}</strong>
          <span className="stat-note">free by default · paid per provider</span>
        </div>
      </div>

      <Card
        title="Fallback order"
        subtitle="Image requests try providers top to bottom, then each provider's models, then that model's keys. A failed key cools down and is skipped."
        actions={
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onTest({ saved: true, kind: 'openai', baseUrl: '' })}
          >
            Test saved chain
          </button>
        }
      >
        <Notice>
          Providers, models and keys are used in the order you added them. Use ↑ / ↓ to reorder providers.
        </Notice>
      </Card>

      <Card title="Add an image provider" subtitle="Image keys are kept separate from chat providers.">
        <div className="form-grid">
          <Field label="Name">
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="Cloudflare Workers AI, OpenAI Images…"
            />
          </Field>
          <Field label="Type">
            <select
              value={draft.kind}
              onChange={(e) => {
                const kind = e.target.value;
                setDraft({ ...draft, kind, baseUrl: defaultBaseUrl(kind) });
              }}
            >
              {IMAGE_KINDS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          {cloudflare ? (
            <Field label="Account ID" hint="Optional if you set an account-specific base URL below.">
              <input
                value={draft.accountId}
                onChange={(e) => setDraft({ ...draft, accountId: e.target.value })}
                placeholder="Cloudflare account id"
              />
            </Field>
          ) : (
            <Field label="Base URL" hint="OpenAI-compatible root ending at /v1.">
              <input
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder={defaultBaseUrl(draft.kind)}
              />
            </Field>
          )}
        </div>
        {cloudflare ? (
          <Field label="Base URL override (optional)" hint="Default: https://api.cloudflare.com/client/v4">
            <input
              value={draft.baseUrl}
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
              placeholder="https://api.cloudflare.com/client/v4"
            />
          </Field>
        ) : null}
        <div className="row-actions">
          <button type="button" className="btn" onClick={create} disabled={!draft.name || busy}>
            {busy ? 'Adding…' : 'Add image provider'}
          </button>
          {error ? <small className="error">{error}</small> : null}
        </div>
      </Card>

      <State loading={providers.loading} error={providers.error} onRetry={providers.reload}>
        {providers.data?.length ? (
          providers.data.map((provider, index) => (
            <ImageProviderCard
              key={provider.id}
              provider={provider}
              index={index}
              total={providers.data.length}
              onChanged={refresh}
              onMove={move}
              onTest={onTest}
            />
          ))
        ) : (
          <div className="empty">
            No image providers yet. Add Cloudflare Workers AI, an OpenAI-compatible image endpoint, or Gemini above.
          </div>
        )}
      </State>
    </>
  );
}
