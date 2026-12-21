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

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const provider = await company.createProvider(draft);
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
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Add provider"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <h2>Add provider</h2>
            <p className="muted">
              Name it whatever the vendor is called. Keys, limits and models are added on the card afterwards.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="modal-body">
          <div className="form-grid">
            <Field label="Name">
              <input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="OpenRouter, Groq, DeepSeek, tokenrouter…"
                autoFocus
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
                {PROVIDER_KINDS.map((kind) => (
                  <option key={kind.value} value={kind.value}>
                    {kind.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field
            label="Base URL"
            hint={
              draft.kind === 'mock'
                ? 'The built-in simulator needs no base URL.'
                : draft.kind === 'openai'
                  ? 'OpenAI-compatible root ending at /v1.'
                  : 'Leave the default unless the vendor documents a different root.'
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

          <Field label="Notes (optional)">
            <input
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              placeholder="Who pays, what it is for…"
            />
          </Field>

          <Notice tone="bad">{error}</Notice>

          <div className="row-actions" style={{ marginTop: 6 }}>
            <button
              type="button"
              className="btn"
              onClick={submit}
              disabled={!draft.name.trim() || busy}
            >
              {busy ? 'Adding…' : 'Add provider'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
