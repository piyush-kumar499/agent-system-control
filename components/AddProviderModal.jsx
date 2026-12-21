'use client';

import { useEffect, useState } from 'react';
import { Field, Notice } from '@/components/Ui';
import { company } from '@/lib/api';

export const PROVIDER_KINDS = [
  { value: 'openai', label: 'OpenAI-compatible' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'mock', label: 'Built-in simulator' },
];

function defaultBaseUrl(kind) {
  if (kind === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta';
  if (kind === 'anthropic') return 'https://api.anthropic.com/v1';
  if (kind === 'mock') return '';
  return 'https://api.openai.com/v1';
}

const EMPTY = { name: '', kind: 'openai', baseUrl: defaultBaseUrl('openai'), notes: '' };

export default function AddProviderModal({ open, onClose, onCreated }) {
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setDraft(EMPTY);
    setBusy(false);
    setError(null);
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

  const submit = async (event) => {
    event?.preventDefault?.();
    if (!draft.name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const provider = await company.createProvider({ ...draft, name: draft.name.trim() });
      await onCreated?.(provider);
      onClose?.();
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal leader-config-modal prov-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Add provider"
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head prov-modal-head">
          <div className="prov-modal-title">
            <span className="prov-modal-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
            <div>
              <h2>Add provider</h2>
              <p>Create the provider first; keys, limits and models are added on its card afterwards.</p>
            </div>
          </div>
          <button type="button" className="prov-modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="modal-body prov-modal-body">
          <Field label="Name">
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="OpenRouter, Groq, DeepSeek…"
              autoFocus
              autoComplete="off"
            />
          </Field>

          <div className="prov-form-grid">
            <Field label="Type">
              <select
                value={draft.kind}
                onChange={(e) => {
                  const kind = e.target.value;
                  setDraft({ ...draft, kind, baseUrl: defaultBaseUrl(kind) });
                }}
              >
                {PROVIDER_KINDS.map((kind) => (
                  <option key={kind.value} value={kind.value}>
                    {kind.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label="Base URL"
              hint={
                draft.kind === 'mock'
                  ? 'Not needed for the built-in simulator.'
                  : draft.kind === 'openai'
                    ? 'Root ending at /v1.'
                    : 'Keep the default unless the vendor documents another root.'
              }
            >
              <input
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder={defaultBaseUrl(draft.kind)}
                disabled={draft.kind === 'mock'}
                autoComplete="off"
              />
            </Field>
          </div>

          <Field label="Notes" hint="Optional — useful for who pays or what it is used for.">
            <input
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              placeholder="e.g. free tier for chat agents"
            />
          </Field>

          <Notice tone="bad">{error}</Notice>

          <div className="prov-modal-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn btn-sm" disabled={!draft.name.trim() || busy}>
              {busy ? 'Adding…' : 'Add provider'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
