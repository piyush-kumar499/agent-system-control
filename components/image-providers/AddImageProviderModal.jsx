'use client';

import { useEffect, useState } from 'react';
import { Field, Notice } from '@/components/Ui';
import { company } from '@/lib/api';
import { IMAGE_KINDS } from './ImageProviderCard';

function defaultBaseUrl(kind) {
  if (kind === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta';
  if (kind === 'cloudflare') return '';
  return 'https://api.openai.com/v1';
}

const EMPTY = { name: '', kind: 'openai', baseUrl: defaultBaseUrl('openai'), accountId: '', notes: '' };

export default function AddImageProviderModal({ open, onClose, onCreated }) {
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

  const cloudflare = draft.kind === 'cloudflare';

  const submit = async (event) => {
    event?.preventDefault?.();
    if (!draft.name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const provider = await company.createImageProvider({ ...draft, name: draft.name.trim() });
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
        aria-label="Add image provider"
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
              <h2>Add image provider</h2>
              <p>Image keys and models stay separate from chat providers.</p>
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
              placeholder="Cloudflare Workers AI, OpenAI Images…"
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
                {IMAGE_KINDS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>

            {cloudflare ? (
              <Field label="Account ID" hint="Needed for Cloudflare account endpoints.">
                <input
                  value={draft.accountId}
                  onChange={(e) => setDraft({ ...draft, accountId: e.target.value })}
                  placeholder="Cloudflare account id"
                  autoComplete="off"
                />
              </Field>
            ) : (
              <Field
                label="Base URL"
                hint={draft.kind === 'gemini' ? 'Default Google Gemini root.' : 'OpenAI-compatible root ending at /v1.'}
              >
                <input
                  value={draft.baseUrl}
                  onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                  placeholder={defaultBaseUrl(draft.kind)}
                  autoComplete="off"
                />
              </Field>
            )}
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

          <Field label="Notes" hint="Optional — useful for limits or what it is used for.">
            <input
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              placeholder="e.g. Cloudflare free tier"
            />
          </Field>

          <Notice tone="bad">{error}</Notice>

          <div className="prov-modal-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn btn-sm" disabled={!draft.name.trim() || busy}>
              {busy ? 'Adding…' : 'Add image provider'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
