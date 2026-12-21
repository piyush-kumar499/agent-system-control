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

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const provider = await company.createImageProvider(draft);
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
        aria-label="Add image provider"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <h2>Add image provider</h2>
            <p className="muted">Image keys are kept separate from chat providers.</p>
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
                placeholder="Cloudflare Workers AI, OpenAI Images…"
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
                {IMAGE_KINDS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {cloudflare ? (
            <Field label="Account ID" hint="Optional if you set an account-specific base URL below.">
              <input
                value={draft.accountId}
                onChange={(e) => setDraft({ ...draft, accountId: e.target.value })}
                placeholder="Cloudflare account id"
              />
            </Field>
          ) : null}

          <Field
            label={cloudflare ? 'Base URL override (optional)' : 'Base URL'}
            hint={
              cloudflare
                ? 'Default: https://api.cloudflare.com/client/v4'
                : draft.kind === 'gemini'
                  ? 'Default: https://generativelanguage.googleapis.com/v1beta'
                  : 'OpenAI-compatible root ending at /v1.'
            }
          >
            <input
              value={draft.baseUrl}
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
              placeholder={cloudflare ? 'https://api.cloudflare.com/client/v4' : defaultBaseUrl(draft.kind)}
              autoComplete="off"
            />
          </Field>

          <Field label="Notes (optional)">
            <input
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              placeholder="Free tier limits, what it is for…"
            />
          </Field>

          <Notice tone="bad">{error}</Notice>

          <div className="row-actions" style={{ marginTop: 6 }}>
            <button type="button" className="btn" onClick={submit} disabled={!draft.name.trim() || busy}>
              {busy ? 'Adding…' : 'Add image provider'}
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
