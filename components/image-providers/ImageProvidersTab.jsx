'use client';

import { useMemo, useState } from 'react';
import { Notice, State, useApi } from '@/components/Ui';
import { company } from '@/lib/api';
import AddImageProviderModal from './AddImageProviderModal';
import ImageProviderCard from './ImageProviderCard';

export default function ImageProvidersTab({ onTest }) {
  const providers = useApi(() => company.imageProviders(), []);
  const [addOpen, setAddOpen] = useState(false);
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

  return (
    <>
      <div className="prov-stats">
        <div className="prov-stat">
          <span className="prov-stat-label">Image providers</span>
          <strong className="prov-stat-value">{(providers.data || []).length}</strong>
          <span className="prov-stat-note">ordered fallback chain</span>
        </div>
        <div className="prov-stat">
          <span className="prov-stat-label">Image keys</span>
          <strong className="prov-stat-value">{totalKeys}</strong>
          <span className="prov-stat-note">separate from chat keys</span>
        </div>
        <div className="prov-stat">
          <span className="prov-stat-label">Image models</span>
          <strong className="prov-stat-value">{totalModels}</strong>
          <span className="prov-stat-note">free by default · paid per provider</span>
        </div>
      </div>

      <div className="prov-toolbar">
        <div className="prov-toolbar-copy">
          <h2>Fallback order</h2>
          <p>
            Requests try providers top to bottom, then each provider&apos;s models, then that model&apos;s keys. A
            failed key cools down and is skipped. Use ↑ / ↓ to reorder. <strong>Fetch models</strong> only lists what a
            provider serves — nothing is stored until you click a model.
          </p>
        </div>
        <div className="prov-toolbar-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onTest({ saved: true, kind: 'openai', baseUrl: '' })}
            title="Test the saved image provider chain"
          >
            Test saved chain
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setAddOpen(true)}>
            + Add image provider
          </button>
        </div>
      </div>

      <Notice tone="bad">{error}</Notice>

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
            No image providers yet. Use “Add image provider” to create Cloudflare Workers AI, an OpenAI-compatible
            endpoint, or Gemini.
          </div>
        )}
      </State>

      <AddImageProviderModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={refresh} />
    </>
  );
}
