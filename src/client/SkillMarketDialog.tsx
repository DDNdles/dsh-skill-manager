import React, { useEffect, useState } from 'react';
import {
  Button, IconSearchOutlineRegular, Input, Modal, SegmentedControl, Tag,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { MARKET_CATALOG, type MarketSkill, type MarketSource } from '../core/market.js';
import { isMissingMarketEndpoint, rpc } from './rpc.js';

type Translator = (key: string, params?: Record<string, unknown>) => string;
const SOURCE_LABELS: Record<MarketSource, string> = { anthropic: 'Anthropic', openai: 'OpenAI' };
type SourceFilter = MarketSource | 'all';

export function SkillMarketDialog({ ctx, t, onClose, onInstalled }: {
  ctx: any;
  t: Translator;
  onClose: () => void;
  onInstalled: (name: string) => void;
}) {
  const [items, setItems] = useState<MarketSkill[] | null>(null);
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [staleHost, setStaleHost] = useState(false);
  const [reload, setReload] = useState(0);
  const [installing, setInstalling] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void rpc<MarketSkill[]>(ctx, 'listMarketSkills', {}, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setItems(result);
        setStaleHost(false);
      },
      (cause: unknown) => {
        if (controller.signal.aborted) return;
        if (isMissingMarketEndpoint(cause, 'listMarketSkills')) setStaleHost(true);
        else setError(cause instanceof Error ? cause.message : String(cause));
      },
    );
    return () => controller.abort();
  }, [ctx, reload]);

  const install = async (skill: MarketSkill) => {
    if (installing !== null || staleHost) return;
    setInstalling(skill.id);
    setError('');
    try {
      const result = await rpc<{ name: string }>(ctx, 'installMarketSkill', { id: skill.id });
      setItems((current) => current?.map((item) => item.id === skill.id ? { ...item, installed: true } : item) ?? null);
      onInstalled(result.name);
    } catch (cause) {
      if (isMissingMarketEndpoint(cause, 'installMarketSkill')) setStaleHost(true);
      else setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setInstalling(null);
    }
  };

  const needle = query.trim().toLowerCase();
  const visible = (staleHost ? MARKET_CATALOG.map((item) => ({ ...item, installed: false })) : items)
    ?.filter((item) => (filter === 'all' || item.source === filter) &&
    `${item.name} ${item.description} ${item.repository}`.toLowerCase().includes(needle));

  return (
    <Modal
      open
      title={t('market.title')}
      description={t('market.description')}
      closeLabel={t('common.cancel')}
      onClose={() => { if (installing === null) onClose(); }}
    >
      <div className="dsm dsm-market" data-testid="dsh-skill-manager-market">
        <div className="dsm-market-filters">
          <SegmentedControl
            id="dsm-market-source"
            value={filter}
            options={[
              { value: 'all', label: t('skills.filter.all') },
              { value: 'anthropic', label: 'Anthropic' },
              { value: 'openai', label: 'OpenAI' },
            ]}
            onChange={setFilter}
            label={t('market.source')}
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('market.search')}
            aria-label={t('market.search')}
            icon={<IconSearchOutlineRegular size={14} />}
          />
        </div>
        {staleHost || error ? (
          <div className="dsm-market-notice">
            <span role="status">{staleHost ? t('market.restartRequired') : error}</span>
            <Button variant="outline" size="sm" onClick={() => {
              setError('');
              setStaleHost(false);
              setItems(null);
              setReload((current) => current + 1);
            }}>{t('common.refresh')}</Button>
          </div>
        ) : null}
        <div className="dsm-market-list" aria-busy={installing !== null || (!error && !staleHost && items === null)}>
          {items === null && !error && !staleHost ? <span className="dsm-row-meta">{t('common.loading')}</span> : null}
          {visible?.length === 0 ? <span className="dsm-row-meta">{t('market.empty')}</span> : null}
          {visible?.map((item) => (
            <div key={item.id} className="dsm-market-card">
              <div className="dsm-market-copy">
                <div className="dsm-row-title-line">
                  <span className="dsm-row-title">{item.name}</span>
                  <Tag tone="outline">{SOURCE_LABELS[item.source]}</Tag>
                  {item.requiresAdaptation ? <Tag tone="outline">{t('market.adaptation')}</Tag> : null}
                </div>
                <span className="dsm-row-meta">{item.description}</span>
                <a
                  className="dsm-market-link dsm-mono"
                  href={`https://github.com/${item.repository}/tree/${item.revision}/${item.directory}`}
                  target="_blank"
                  rel="noreferrer noopener"
                >{item.repository}@{item.revision.slice(0, 7)}</a>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={staleHost || item.installed || installing !== null}
                onClick={() => void install(item)}
              >
                {item.installed ? t('market.installed') : installing === item.id ? t('common.loading') : t('market.install')}
              </Button>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
