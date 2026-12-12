import React, { useEffect, useState } from 'react';
import { Button, Input, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import { MARKET_CATALOG, type MarketRepository, type MarketSkill } from '../core/market.js';
import type { SkillCatalogResponse, SkillListItem } from '../core/types.js';
import { isMissingMarketEndpoint, rpc } from './rpc.js';

type Translator = (key: string, params?: Record<string, unknown>) => string;
const BUILTIN_SOURCES = { anthropic: 'Anthropic', openai: 'OpenAI' };
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export function SkillMarketPage({ ctx, t }: { ctx: any; t: Translator }) {
  const [items, setItems] = useState<MarketSkill[] | null>(null);
  const [localSkills, setLocalSkills] = useState<SkillListItem[] | null>(null);
  const [sources, setSources] = useState<MarketRepository[] | null>(null);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [loadError, setLoadError] = useState('');
  const [localError, setLocalError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [staleHost, setStaleHost] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [showSources, setShowSources] = useState(false);
  const [repository, setRepository] = useState('');
  const [directory, setDirectory] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setLoadError('');
    setLocalError('');
    void rpc<SkillCatalogResponse>(ctx, 'listSkills', {}, signal).then(
      (result) => { if (!signal.aborted) setLocalSkills(result.skills.filter((skill) => skill.group === 'user')); },
      (error: unknown) => { if (!signal.aborted) setLocalError(message(error)); },
    );
    void Promise.all([
      rpc<MarketSkill[]>(ctx, 'listMarketSkills', {}, signal),
      rpc<MarketRepository[]>(ctx, 'listMarketRepositories', {}, signal),
    ]).then(
      ([skills, customSources]) => {
        if (signal.aborted) return;
        setItems(skills);
        setSources(customSources);
        setStaleHost(false);
      },
      (error: unknown) => {
        if (signal.aborted) return;
        if (isMissingMarketEndpoint(error, 'listMarketSkills') || isMissingMarketEndpoint(error, 'listMarketRepositories')) {
          setStaleHost(true);
          setSources(null);
        } else setLoadError(message(error));
      },
    );
    return () => controller.abort();
  }, [ctx, reload]);

  const refresh = () => setReload((current) => current + 1);
  const run = async (key: string, operation: () => Promise<void>) => {
    if (busy !== null || staleHost) return;
    setBusy(key);
    setNotice('');
    setActionError('');
    try {
      await operation();
      refresh();
    } catch (error) {
      if (isMissingMarketEndpoint(error, 'installMarketSkill') ||
          isMissingMarketEndpoint(error, 'addMarketRepository') ||
          isMissingMarketEndpoint(error, 'removeMarketRepository')) setStaleHost(true);
      else setActionError(message(error));
    } finally {
      setBusy(null);
    }
  };

  const sourceNames = new Map<string, string>(Object.entries(BUILTIN_SOURCES));
  for (const source of sources ?? []) {
    sourceNames.set(source.id, [source.repository, source.directory].filter(Boolean).join(' / '));
  }
  const needle = query.trim().toLowerCase();
  const localNames = new Set(localSkills?.map((skill) => skill.name));
  const visible = (staleHost ? MARKET_CATALOG.map((skill) => ({ ...skill, installed: localNames.has(skill.name) })) : items)
    ?.filter((skill) => (filter === 'all' || skill.source === filter) &&
      `${skill.name} ${skill.description} ${skill.repository} ${skill.directory}`.toLowerCase().includes(needle));

  return (
    <div className="dsm dsm-market" data-testid="dsh-skill-manager-market">
      <div className="dsm-market-columns">
        <section className="dsm-market-panel" aria-labelledby="dsm-installed-heading">
          <h2 id="dsm-installed-heading">{t('market.localTitle')}</h2>
          <div className="dsm-row-meta">{t('market.localHint')}</div>
          {localError ? <span role="alert">{localError}</span> : null}
          <div className="dsm-market-list">
            {localSkills === null && !localError ? <span>{t('common.loading')}</span> : null}
            {localSkills?.length === 0 ? <span>{t('market.localEmpty')}</span> : null}
            {localSkills?.map((skill) => (
              <div key={skill.key} className="dsm-market-card">
                <div className="dsm-market-copy">
                  <span className="dsm-row-title">{skill.name}</span>
                  <span className="dsm-row-meta">{skill.description}</span>
                </div>
                {!skill.enabled ? <Tag tone="outline">{t('skills.filter.disabled')}</Tag> : null}
              </div>
            ))}
          </div>
        </section>
        <section className="dsm-market-panel" aria-labelledby="dsm-market-heading">
          <div className="dsm-market-header">
            <h2 id="dsm-market-heading">{t('market.browseTitle')}</h2>
            <Button variant="outline" size="sm" disabled={staleHost || !sources} onClick={() => setShowSources((value) => !value)} aria-expanded={showSources}>
              {t('market.manageSources')}
            </Button>
          </div>
          {showSources && sources && !staleHost ? (
            <div className="dsm-market-sources">
              <form className="dsm-market-filters" onSubmit={(event) => {
                event.preventDefault();
                void run('add', async () => {
                  const source = await rpc<MarketRepository>(ctx, 'addMarketRepository', { repository, directory });
                  setRepository('');
                  setDirectory('');
                  setFilter(source.id);
                  setQuery('');
                  setNotice(t('market.sourceAdded', { count: source.skills.length }));
                });
              }}>
                <label>
                  {t('market.repositoryLabel')}
                  <Input value={repository} onChange={(event) => setRepository(event.target.value)} placeholder="owner/repository" required />
                </label>
                <label>
                  {t('market.directoryLabel')}
                  <Input value={directory} onChange={(event) => setDirectory(event.target.value)} placeholder="skills" />
                </label>
                <button type="submit" className="dsm-action-pill" disabled={busy !== null || !repository.trim()}>
                  {busy === 'add' ? t('common.loading') : t('market.addSource')}
                </button>
              </form>
              {sources.map((source) => (
                <div className="dsm-market-card" key={source.id}>
                  <div className="dsm-market-copy">
                    <span>{sourceNames.get(source.id)}</span>
                    <span className="dsm-row-meta">{source.revision.slice(0, 7)} · {t('market.sourceAdded', { count: source.skills.length })}</span>
                  </div>
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void run(source.id, async () => {
                    await rpc(ctx, 'removeMarketRepository', { id: source.id });
                    if (filter === source.id) setFilter('all');
                  })}>{t('market.removeSource')}</Button>
                </div>
              ))}
            </div>
          ) : null}
          <div className="dsm-market-filters">
            <label>
              {t('market.source')}
              <select value={sourceNames.has(filter) ? filter : 'all'} onChange={(event) => setFilter(event.target.value)}>
                <option value="all">{t('skills.filter.all')}</option>
                {[...sourceNames].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder={t('market.search')} aria-label={t('market.search')} />
          </div>
          {staleHost || loadError || actionError ? (
            <div className="dsm-market-notice">
              <span role="status">{staleHost ? t('market.restartRequired') : actionError || loadError}</span>
              <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => { setActionError(''); refresh(); }}>{t('common.refresh')}</Button>
            </div>
          ) : null}
          {notice ? <span role="status">{notice}</span> : null}
          <div className="dsm-market-list" aria-busy={busy !== null || (!loadError && !staleHost && items === null)}>
            {items === null && !loadError && !staleHost ? <span>{t('common.loading')}</span> : null}
            {visible?.length === 0 ? <span>{t('market.empty')}</span> : null}
            {visible?.map((item) => (
              <div key={item.id} className="dsm-market-card">
                <div className="dsm-market-copy">
                  <div className="dsm-row-title-line">
                    <span className="dsm-row-title">{item.name}</span>
                    <Tag tone="outline">{sourceNames.get(item.source)}</Tag>
                    {item.requiresAdaptation ? <Tag tone="outline">{t('market.adaptation')}</Tag> : null}
                  </div>
                  {item.description ? <span className="dsm-row-meta">{item.description}</span> : null}
                  <a className="dsm-market-link dsm-mono"
                    href={`https://github.com/${item.repository}/tree/${item.revision}/${item.directory.split('/').map(encodeURIComponent).join('/')}`}
                    target="_blank" rel="noreferrer noopener">{item.repository}@{item.revision.slice(0, 7)}</a>
                </div>
                <Button variant="outline" size="sm" disabled={staleHost || item.installed || busy !== null}
                  onClick={() => void run(item.id, async () => {
                    const result = await rpc<{ name: string }>(ctx, 'installMarketSkill', { id: item.id });
                    setItems((current) => current?.map((skill) => skill.name === result.name ? { ...skill, installed: true } : skill) ?? null);
                    setNotice(t('market.installDone', { name: result.name }));
                  })}>
                  {item.installed ? t('market.installed') : busy === item.id ? t('common.loading') : t('market.install')}
                </Button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
