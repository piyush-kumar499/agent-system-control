'use client';

import { useEffect, useState } from 'react';
import { Badge, Field, Notice } from '@/components/Ui';
import { company } from '@/lib/api';
import { CLOUDFLARE_PRESETS, IMAGE_KINDS, imageKindLabel, normalizeCloudflare } from './ImageProviderCard';

const EMPTY = {
  kind: 'openai',
  baseUrl: '',
  accountId: '',
  apiKey: '',
  modelId: '',
  prompt: '',
  models: [],
};

function defaultBaseUrl(kind) {
  if (kind === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta';
  if (kind === 'cloudflare') return '';
  return 'https://api.openai.com/v1';
}

export default function TestImageProviderModal({ open, onClose, initial = null }) {
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState('');
  const [fetchNotice, setFetchNotice] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    const kind = IMAGE_KINDS.some((item) => item.value === initial?.kind) ? initial.kind : 'openai';
    setDraft({
      ...EMPTY,
      kind,
      baseUrl: initial?.baseUrl || defaultBaseUrl(kind),
      accountId: initial?.accountId || '',
      modelId: initial?.modelId || '',
    });
    setBusy('');
    setFetchNotice(null);
    setResult(null);
    setError(null);
  }, [open, initial]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const kind = draft.kind;
  const cloudflare = kind === 'cloudflare';
  const needsBase = !cloudflare;
  const models = Array.isArray(draft.models) ? draft.models : [];
  const presets = cloudflare && !models.length ? CLOUDFLARE_PRESETS : [];

  const fetchModels = async () => {
    setBusy('fetch');
    setFetchNotice(null);
    setError(null);
    try {
      const data = await company.fetchImageModels({
        accountId: draft.accountId.trim(),
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim(),
      });
      const list = Array.isArray(data?.models) ? data.models : [];
      setDraft((current) => ({ ...current, models: list }));
      setFetchNotice(
        list.length ? `Found ${list.length} Cloudflare text-to-image model${list.length === 1 ? '' : 's'}` : 'No models found',
      );
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy('');
    }
  };

  const runTest = async () => {
    setBusy('test');
    setResult(null);
    setError(null);
    try {
      const outcome = await company.testImageProvider({
        kind,
        baseUrl: draft.baseUrl.trim(),
        accountId: draft.accountId.trim(),
        apiKey: draft.apiKey.trim(),
        modelId: draft.modelId.trim(),
        prompt: draft.prompt.trim(),
      });
      setResult(outcome);
      if (!outcome.ok) setError(outcome.error || 'Image test failed');
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy('');
    }
  };

  const testSaved = async () => {
    setBusy('saved');
    setResult(null);
    setError(null);
    try {
      const outcome = await company.testImage({ prompt: draft.prompt.trim() });
      setResult(outcome);
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy('');
    }
  };

  const canRun =
    draft.apiKey.trim() &&
    draft.modelId.trim() &&
    (cloudflare ? draft.accountId.trim() || draft.baseUrl.trim() : draft.baseUrl.trim());

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal leader-config-modal prov-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Test image generation"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head prov-modal-head">
          <div className="prov-modal-title">
            <span className="prov-modal-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="16" rx="3" />
                <circle cx="9" cy="10" r="1.5" />
                <path d="m21 16-5.2-5.2a1.5 1.5 0 0 0-2.1 0L6 18.5" />
              </svg>
            </span>
            <div>
              <h2>Test unsaved image provider</h2>
              <p>Check an image provider with one real generation. Nothing is saved — no provider, key, model or image — and the key is masked out of errors.</p>
            </div>
          </div>
          <button type="button" className="prov-modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="modal-body prov-modal-body">
          <div className="prov-form-grid">
            <Field label="Provider kind">
              <select
                value={kind}
                onChange={(e) => {
                  const next = e.target.value;
                  setDraft({ ...draft, kind: next, baseUrl: defaultBaseUrl(next), models: [] });
                  setFetchNotice(null);
                  setResult(null);
                  setError(null);
                }}
              >
                {IMAGE_KINDS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={cloudflare ? 'Account ID' : 'Base URL'}
              hint={
                cloudflare
                  ? 'Optional if your base URL already includes the account.'
                  : kind === 'gemini'
                    ? 'Default: https://generativelanguage.googleapis.com/v1beta'
                    : 'OpenAI-compatible root ending at /v1.'
              }
            >
              <input
                value={cloudflare ? draft.accountId : draft.baseUrl}
                onChange={(e) =>
                  setDraft({ ...draft, [cloudflare ? 'accountId' : 'baseUrl']: e.target.value })
                }
                placeholder={cloudflare ? 'Cloudflare account id' : defaultBaseUrl(kind)}
                autoComplete="off"
              />
            </Field>
          </div>

          {cloudflare ? (
            <Field label="Base URL override" hint="Optional — default is https://api.cloudflare.com/client/v4.">
              <input
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder="https://api.cloudflare.com/client/v4"
                autoComplete="off"
              />
            </Field>
          ) : null}

          <Field label="API key" hint="Used only for this check. It is never stored or logged.">
            <input
              type="password"
              value={draft.apiKey}
              onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
              placeholder={cloudflare ? 'Cloudflare API token' : 'sk-…'}
              autoComplete="off"
            />
          </Field>

          <div className="prov-modal-toolbar">
            {cloudflare ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy === 'fetch' || !draft.apiKey.trim()}
                onClick={fetchModels}
              >
                {busy === 'fetch' ? 'Fetching…' : 'Fetch models'}
              </button>
            ) : null}
            <button type="button" className="btn btn-sm" disabled={busy === 'test' || !canRun} onClick={runTest}>
              {busy === 'test' ? 'Generating…' : 'Test image generation'}
            </button>
          </div>

          {models.length ? (
            <Field label={`Cloudflare models (${models.length})`}>
              <select
                value={models.some((m) => m.modelId === draft.modelId) ? draft.modelId : ''}
                onChange={(e) => setDraft({ ...draft, modelId: e.target.value })}
              >
                <option value="">Choose a model…</option>
                {models.map((model) => (
                  <option key={model.modelId} value={model.modelId}>
                    {model.modelId}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          {presets.length ? (
            <Field label="Quick presets">
              <div className="prov-preset-grid">
                {presets.map((preset) => (
                  <button
                    key={preset.modelId}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setDraft({ ...draft, modelId: preset.modelId })}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </Field>
          ) : null}

          <Field label="Model id" hint={cloudflare ? 'cf/… is normalized to @cf/…' : 'e.g. gpt-image-1 or gemini-2.5-flash-image'}>
            <input
              value={draft.modelId}
              onChange={(e) => setDraft({ ...draft, modelId: e.target.value })}
              onBlur={() => {
                if (cloudflare && draft.modelId) setDraft({ ...draft, modelId: normalizeCloudflare(draft.modelId) });
              }}
              placeholder={cloudflare ? 'e.g. @cf/black-forest-labs/flux-1-schnell' : 'e.g. gpt-image-1'}
              autoComplete="off"
            />
          </Field>

          <Field label="Prompt (optional)">
            <input
              value={draft.prompt}
              onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
              placeholder="e.g. A bright modern study desk, editorial illustration"
            />
          </Field>

          <Notice tone="ok">{fetchNotice}</Notice>
          <Notice tone="bad">{error}</Notice>

          {initial?.saved ? (
            <div className="prov-modal-section" style={{ marginTop: 12, marginBottom: 0 }}>
              <span className="prov-modal-section-title">Saved chain</span>
              <div className="prov-modal-toolbar" style={{ marginBottom: 0 }}>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy === 'saved'} onClick={testSaved}>
                  {busy === 'saved' ? 'Testing saved chain…' : 'Test saved fallback chain'}
                </button>
                <small>Uses your saved image providers, models and keys in fallback order.</small>
              </div>
            </div>
          ) : null}

          {result?.preview || result?.url ? (
            <div className="prov-result-card">
              <div className="leader-config-status">
                <Badge tone={result.ok === false ? 'bad' : 'good'}>{result.ok === false ? 'Failed' : 'Generated'}</Badge>
                <Badge tone="neutral">{imageKindLabel(result.kind || kind)}</Badge>
                {result.modelId ? <Badge tone="neutral">{result.modelId}</Badge> : null}
                <Badge tone="neutral">{Number(result.elapsedMs || 0)}ms</Badge>
                {result.width ? (
                  <Badge tone="neutral">
                    {result.width}×{result.height}
                  </Badge>
                ) : null}
                {result.attempts ? <Badge tone="neutral">{result.attempts} attempt(s)</Badge> : null}
              </div>
              <img
                className="prov-result-preview"
                src={result.preview || result.url}
                alt="Image generation test preview"
              />
              <p className="prov-result-line">
                {result.provider ? `${result.provider} · ` : ''}
                Not saved.
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
