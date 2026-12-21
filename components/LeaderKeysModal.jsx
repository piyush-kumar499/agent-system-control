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
  modelId: '',
  apiKey: '',
  models: [],
};

function defaultBaseUrl(kind) {
  if (kind === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta';
  if (kind === 'anthropic') return 'https://api.anthropic.com/v1';
  return 'https://api.openai.com/v1';
}

const ROLE_LABELS = {
  ceo: 'CEO',
  manager: 'Manager',
  submanager: 'Sub-manager',
};

function LeaderConfigForm({ role, config, onChanged }) {
  const roleName = ROLE_LABELS[role] || role;
  const isSubmanager = role === 'submanager';
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    setDraft({
      kind: config?.kind || 'openai',
      baseUrl: config?.baseUrl || '',
      modelId: config?.modelId || '',
      apiKey: '',
      models: config?.models || [],
    });
  }, [role, config?.kind, config?.baseUrl, config?.modelId, config?.keySet, config?.updatedAt]);

  const act = async (name, fn) => {
    setBusy(name);
    setNotice(null);
    setError(null);
    try {
      const message = await fn();
      if (message) setNotice(message);
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy('');
    }
  };

  const fetchModels = () =>
    act('fetch', async () => {
      const result = await company.fetchLeaderModels(role, {
        kind: draft.kind,
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim() || undefined,
      });
      const models = Array.isArray(result?.models) ? result.models : [];
      setDraft((current) => ({ ...current, models }));
      return models.length
        ? `Found ${models.length} model${models.length === 1 ? '' : 's'}`
        : 'The provider returned no models';
    });

  const save = () =>
    act('save', async () => {
      if (!draft.modelId.trim()) throw new Error('Choose a model or enter a model id first');
      const saved = await company.saveLeaderConfig(role, {
        kind: draft.kind,
        baseUrl: draft.baseUrl.trim(),
        modelId: draft.modelId.trim(),
        apiKey: draft.apiKey.trim() || undefined,
        models: draft.models,
      });
      setDraft((current) => ({ ...current, apiKey: '' }));
      onChanged(saved);
      return `${roleName} provider saved — keys stay masked`;
    });

  const clearKey = () =>
    act('clear', async () => {
      if (!window.confirm(`Remove the saved API key for the ${roleName}?`)) return null;
      const saved = await company.saveLeaderConfig(role, { clearKey: true });
      onChanged(saved);
      return `${roleName} API key removed`;
    });

  const removeConfig = () =>
    act('remove', async () => {
      if (!window.confirm(`Remove the ${roleName} dedicated provider configuration?`)) return null;
      await company.deleteLeaderConfig(role);
      onChanged(null);
      return `${roleName} provider configuration removed`;
    });

  const removeModel = (modelId) =>
    act(`model-${modelId}`, async () => {
      const saved = await company.deleteLeaderModel(role, modelId);
      setDraft((current) => ({
        ...current,
        models: saved?.models || current.models.filter((model) => model.modelId !== modelId),
        modelId: saved?.modelId || (current.modelId === modelId ? '' : current.modelId),
      }));
      onChanged(saved);
      return `${modelId} removed`;
    });

  const models = Array.isArray(draft.models) ? draft.models : [];
  const listId = `leader-models-${role}`;

  return (
    <div>
      <div className="leader-config-status">
        <Badge tone={config?.keySet ? 'good' : 'warn'}>{config?.keySet ? 'Key saved' : 'No key saved'}</Badge>
        {config?.modelId ? <Badge tone="neutral">{config.modelId}</Badge> : null}
        {config?.lastError ? (
          <span className="soft" style={{ fontSize: 12 }}>
            Last error: {config.lastError}
          </span>
        ) : null}
      </div>

      <p className="prov-modal-help">
        {isSubmanager
          ? 'This shared key is used only by the two model-quality sub-managers for benchmarking and judging. If it fails, the Manager config is tried next, then the CEO config. Regular agents and teams never see or use it.'
          : `This key is used only by the ${roleName}. If it fails, the other leader’s key is tried next (a sub-manager falls back to the Manager, then the CEO). Regular agents and teams never see or use it.`}
      </p>

      <div className="form-grid">
        <Field label="Provider kind" hint="Same wire formats as the normal provider settings.">
          <select
            value={draft.kind}
            onChange={(e) => setDraft({ ...draft, kind: e.target.value })}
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
            draft.kind === 'openai'
              ? 'OpenAI-compatible root ending at /v1.'
              : draft.kind === 'anthropic'
                ? 'Default: https://api.anthropic.com/v1'
                : draft.kind === 'gemini'
                  ? 'Default: https://generativelanguage.googleapis.com/v1beta'
                  : 'The built-in simulator needs no base URL or key.'
          }
        >
          <input
            value={draft.baseUrl}
            onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
            placeholder={defaultBaseUrl(draft.kind)}
          />
        </Field>
      </div>

      <Field
        label="API key"
        hint={
          config?.keySet
            ? `Saved key is masked (${config.keyMask}). Leave blank to keep it, or paste a new key to replace it.`
            : `Paste the ${roleName}-only API key. It is encrypted before saving.`
        }
      >
        <input
          type="password"
          value={draft.apiKey}
          onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
          placeholder={config?.keySet ? '•••••••• (unchanged)' : 'sk-…'}
          autoComplete="off"
        />
      </Field>

      <div className="prov-modal-toolbar">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={busy === 'fetch' || (draft.kind !== 'mock' && !draft.baseUrl.trim() && draft.kind === 'openai')}
          onClick={fetchModels}
        >
          {busy === 'fetch' ? 'Fetching…' : 'Fetch models'}
        </button>
        <button type="button" className="btn btn-sm" disabled={busy === 'save'} onClick={save}>
          {busy === 'save' ? 'Saving…' : 'Save provider'}
        </button>
        {config?.keySet ? (
          <button type="button" className="btn btn-danger btn-sm" disabled={busy === 'clear'} onClick={clearKey}>
            {busy === 'clear' ? 'Removing…' : 'Remove key'}
          </button>
        ) : null}
        {config ? (
          <button type="button" className="btn btn-danger btn-sm" disabled={busy === 'remove'} onClick={removeConfig}>
            {busy === 'remove' ? 'Removing…' : 'Remove config'}
          </button>
        ) : null}
      </div>

      {models.length ? (
        <Field label={`Fetched models (${models.length})`} hint="Pick one here or type a model id manually below.">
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
          <div className="leader-model-list">
            {models.map((model) => (
              <span key={model.modelId} className="leader-model-chip">
                <span className="mono">{model.modelId}</span>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={busy === `model-${model.modelId}`}
                  title={`Remove ${model.modelId} from this list`}
                  aria-label={`Remove ${model.modelId} from this list`}
                  onClick={() => removeModel(model.modelId)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </Field>
      ) : null}

      <Field label="Model id" hint="Use Fetch models or enter any chat model id by hand.">
        <input
          list={listId}
          value={draft.modelId}
          onChange={(e) => setDraft({ ...draft, modelId: e.target.value })}
          placeholder="e.g. gpt-4o-mini"
          autoComplete="off"
        />
        <datalist id={listId}>
          {models.map((model) => (
            <option key={model.modelId} value={model.modelId} />
          ))}
        </datalist>
      </Field>

      <Notice tone="ok">{notice}</Notice>
      <Notice tone="bad">{error}</Notice>
    </div>
  );
}

export default function LeaderKeysModal({ open, onClose }) {
  const [tab, setTab] = useState('ceo');
  const [data, setData] = useState({ ceo: null, manager: null, submanager: null });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setLoading(true);
    setError(null);
    company
      .leaderConfigs()
      .then((result) => {
        if (!alive) return;
        setData({
          ceo: result?.ceo || null,
          manager: result?.manager || null,
          submanager: result?.submanager || null,
        });
      })
      .catch((err) => {
        if (alive) setError(err?.message || String(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const updateRole = (role, config) => setData((current) => ({ ...current, [role]: config }));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal leader-config-modal prov-modal prov-modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label="Leader provider keys"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head prov-modal-head">
          <div className="prov-modal-title">
            <span className="prov-modal-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="8" cy="15" r="4" />
                <path d="m11 12 8-8M17 6l2 2M14 9l2 2" />
              </svg>
            </span>
            <div>
              <h2>Leader provider keys</h2>
              <p>Dedicated provider, model and API key for the CEO, Manager and the two shared Sub-managers. If one fails, the next configured leader key is tried automatically.</p>
            </div>
          </div>
          <button type="button" className="prov-modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="prov-modal-tabs" role="tablist" aria-label="Leader">
          {['ceo', 'manager', 'submanager'].map((role) => (
            <button
              key={role}
              type="button"
              role="tab"
              aria-selected={tab === role}
              className={tab === role ? 'is-active' : ''}
              onClick={() => setTab(role)}
            >
              {ROLE_LABELS[role]}
              {data[role]?.keySet ? (
                <span className="prov-tab-dot" title="Configured" aria-label="Configured" />
              ) : null}
            </button>
          ))}
        </div>

        <div className="modal-body prov-modal-body">
          {loading ? <p className="prov-empty-note">Loading…</p> : null}
          {error ? <Notice tone="bad">{error}</Notice> : null}
          {!loading && !error ? (
            <LeaderConfigForm key={tab} role={tab} config={data[tab]} onChanged={(config) => updateRole(tab, config)} />
          ) : null}
        </div>
      </div>
    </div>
  );
}
