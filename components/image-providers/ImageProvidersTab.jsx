'use client';

import { useMemo, useState } from 'react';
import { Card, Notice, State, useApi } from '@/components/Ui';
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
          <span className="row-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onTest({ saved: true, kind: 'openai', baseUrl: '' })}
            >
              Test saved chain
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setAddOpen(true)}>
              + Add image provider
            </button>
          </span>
        }
      >
        <Notice>
          Providers, models and keys are used in the order you added them. Use ↑ / ↓ to reorder providers.
          <strong> Fetch models</strong> lists what a provider serves — nothing is stored until you click a model.
        </Notice>
        <Notice tone="bad">{error}</Notice>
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
            No image providers yet. Use “Add image provider” to create Cloudflare Workers AI, an OpenAI-compatible
            endpoint, or Gemini.
          </div>
        )}
      </State>

      <AddImageProviderModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={refresh} />
    </>
  );
}
