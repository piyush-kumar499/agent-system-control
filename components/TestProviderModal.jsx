'use client';

import { useEffect, useState } from 'react';
import { Badge, Field, Notice } from '@/components/Ui';
import { company } from '@/lib/api';

const KINDS = [
  { value: 'openai', label: 'OpenAI-compatible' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'mock', label: 'Built-in simulator' },
];

const EMPTY = {
  kind: 'openai',
  baseUrl: '',
  apiKey: '',
  modelId: '',
  models: [],
};

function defaultBaseUrl(kind) {
  if (kind === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta';
  if (kind === 'anthropic') return 'https://api.anthropic.com/v1';
  if (kind === 'mock') return '';
  return 'https://api.openai.com/v1';
}

export default function TestProviderModal({ open, onClose, initial = null }) {
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState('');
  const [fetchNotice, setFetchNotice] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    const kind = initial?.kind && KINDS.some((item) => item.value === initial.kind) ? initial.kind : 'openai';
    setDraft({
      ...EMPTY,
      kind,
      baseUrl: initial?.baseUrl || defaultBaseUrl(kind),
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
  const needsKey = kind !== 'mock';
  const needsBase = kind === 'openai';
  const needsModel = kind !== 'mock';

  const fetchModels = async () => {
    setBusy('fetch');
    setFetchNotice(null);
    setError(null);
    try {
      const data = await company.testProviderModels({
        kind,
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim(),
      });
      const models = Array.isArray(data?.models) ? data.models : [];
      setDraft((current) => ({ ...current, models }));
      const hidden = Number(data?.paidHidden || 0);
      setFetchNotice(
        models.length
          ? `Found ${models.length} free model${models.length === 1 ? '' : 's'}${hidden ? ` (${hidden} paid model${hidden === 1 ? '' : 's'} hidden)` : ''}`
          : `No free models found${hidden ? ` (${hidden} paid hidden)` : ''}`,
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
      const outcome = await company.testProvider({
        kind,
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim(),
        modelId: draft.modelId.trim(),
      });
      setResult(outcome);
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy('');
    }
  };

  const listId = 'test-provider-models';
  const models = Array.isArray(draft.models) ? draft.models : [];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal leader-config-modal prov-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Test unsaved provider"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head prov-modal-head">
          <div className="prov-modal-title">
            <span className="prov-modal-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 2v6M15 2v6M7 8h10v3a5 5 0 0 1-10 0V8ZM12 16v6" />
              </svg>
            </span>
            <div>
              <h2>Test unsaved provider</h2>
              <p>Check a provider, base URL, key and model with one real request. Nothing is saved, and the key is never logged or stored.</p>
            </div>
          </div>
          <button type="button" className="prov-modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="modal-body prov-modal-body">
          <div className="prov-form-grid">
            <Field label="Provider kind" hint="Same wire formats as the provider registry.">
              <select
                value={draft.kind}
                onChange={(e) => {
                  const nextKind = e.target.value;
                  const currentBase = String(draft.baseUrl || '').trim();
                  const keepCustom = currentBase && currentBase !== defaultBaseUrl(draft.kind);
                  setDraft({
                    ...EMPTY,
                    kind: nextKind,
                    baseUrl: keepCustom ? draft.baseUrl : defaultBaseUrl(nextKind),
                    apiKey: draft.apiKey,
                  });
                  setFetchNotice(null);
                  setResult(null);
                  setError(null);
                }}
              >
                {KINDS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Base URL"
              hint={
                kind === 'gemini'
                  ? 'Default: https://generativelanguage.googleapis.com/v1beta'
                  : kind === 'anthropic'
                    ? 'Default: https://api.anthropic.com/v1'
                    : kind === 'mock'
                      ? 'The built-in simulator needs no base URL or key.'
                      : 'OpenAI-compatible root ending at /v1.'
              }
            >
              <input
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder={defaultBaseUrl(kind)}
                disabled={kind === 'mock'}
                autoComplete="off"
              />
            </Field>
          </div>

          <Field
            label="API key"
            hint={
              needsKey
                ? 'Used only for this check. It is not saved and is masked out of any error message.'
                : 'The built-in simulator does not need a key.'
            }
          >
            <input
              type="password"
              value={draft.apiKey}
              onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
              placeholder={needsKey ? 'sk-…' : 'Not required'}
              disabled={!needsKey}
              autoComplete="off"
            />
          </Field>

          <div className="prov-modal-toolbar">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy === 'fetch' || (needsKey && !draft.apiKey.trim()) || (needsBase && !draft.baseUrl.trim())}
              onClick={fetchModels}
            >
              {busy === 'fetch' ? 'Fetching…' : 'Fetch free models'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={
                busy === 'test' ||
                (needsModel && !draft.modelId.trim()) ||
                (needsKey && !draft.apiKey.trim()) ||
                (needsBase && !draft.baseUrl.trim())
              }
              onClick={runTest}
            >
              {busy === 'test' ? 'Testing…' : 'Test provider'}
            </button>
          </div>

          {models.length ? (
            <Field label={`Fetched free models (${models.length})`} hint="Pick one here or type a model id manually below.">
              <select
                value={models.some((model) => model.modelId === draft.modelId) ? draft.modelId : ''}
                onChange={(e) => setDraft({ ...draft, modelId: e.target.value })}
              >
                <option value="">Choose a model…</option>
                {models.map((model) => (
                  <option key={model.modelId} value={model.modelId}>
                    {model.modelId}
                    {model.label && model.label !== model.modelId ? ` — ${model.label}` : ''}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          <Field
            label="Model id"
            hint={
              needsModel
                ? 'Use Fetch free models or type any model id by hand.'
                : 'The built-in simulator answers as mock-1 automatically.'
            }
          >
            <input
              list={listId}
              value={draft.modelId}
              onChange={(e) => setDraft({ ...draft, modelId: e.target.value })}
              placeholder={needsModel ? 'e.g. gpt-4o-mini' : 'mock-1'}
              autoComplete="off"
            />
            <datalist id={listId}>
              {models.map((model) => (
                <option key={model.modelId} value={model.modelId} />
              ))}
            </datalist>
          </Field>

          <Notice tone="ok">{fetchNotice}</Notice>
          <Notice tone="bad">{error}</Notice>

          {result ? (
            <div className="prov-result-card">
              <div className="leader-config-status">
                <Badge tone={result.ok ? 'good' : 'bad'}>{result.ok ? 'Connected' : 'Failed'}</Badge>
                {result.modelId ? <Badge tone="neutral">{result.modelId}</Badge> : null}
                <Badge tone="neutral">{Number(result.latencyMs || 0)}ms</Badge>
              </div>
              {result.ok ? (
                <p className="prov-result-line">
                  Reply <span className="mono">{result.responsePreview}</span>
                </p>
              ) : (
                <Notice tone="bad">{result.error || 'Provider test failed'}</Notice>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
