import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  IconChevronDownOutlineRegular,
  IconEllipsisOutlineRegular,
  IconFolderOpenOutlineRegular,
  IconGlobeOutlineRegular,
  IconInfoOutlineRegular,
  IconLinkOutlineRegular,
  IconLoadingOutlineRegular,
  IconProjectAddOutlineRegular,
  IconRefreshOutlineRegular,
  IconSearchOutlineRegular,
  IconTrashOutlineRegular,
  IconWarningOutlineRegular,
  Input,
  Menu,
  MenuItemButton,
  Modal,
  SegmentedControl,
  Switch,
  Tag,
  Toast,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarketRepository, MarketSkill, MarketSkillPageResponse } from '../core/market.js';
import type {
  SkillCatalogResponse,
  SkillDetailPayload,
  SkillListItem,
  WorkspaceOverrideState,
} from '../core/types.js';
import { isMissingMarketEndpoint, rpc } from './rpc.js';

type Translator = (key: string, params?: Record<string, unknown>) => string;
type SkillPageView = 'installed' | 'market';
type SkillFilterTab = 'all' | 'workspace' | 'user' | 'builtin' | 'disabled';

const BUILTIN_MARKET_SOURCES: Record<string, string> = {
  'awesome-dsh-skills': 'awesome-dsh-skills',
};
const MARKET_PAGE_SIZE = 20;

function buildPaginationRange(page: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, page - 1);
  const right = Math.min(totalPages - 1, page + 1);
  if (left > 2) pages.push('ellipsis');
  for (let current = left; current <= right; current++) {
    pages.push(current);
  }
  if (right < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function marketSkillUrl(item: MarketSkill): string {
  const dir = item.directory
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
  if (!dir && !item.revision) {
    return `https://github.com/${item.repository}`;
  }
  const ref = item.revision || item.branch || 'main';
  const base = `https://github.com/${item.repository}/tree/${encodeURIComponent(ref)}`;
  return dir ? `${base}/${dir}` : base;
}

function formatStars(stars: number): string {
  if (stars >= 10_000) return `${Math.round(stars / 1000)}k`;
  if (stars >= 1000) return `${(stars / 1000).toFixed(1)}k`;
  return String(stars);
}

interface ToastNotice {
  seq: number;
  text: string;
  tone?: 'default' | 'success';
}

function SkillRow({
  skill,
  selectedWorkspace,
  expanded,
  detail,
  detailLoading,
  busy,
  t,
  onToggleDetail,
  onToggleGlobal,
  onSetOverride,
  onOpenDir,
  onRequestUninstall,
}: {
  skill: SkillListItem;
  selectedWorkspace: string | null;
  expanded: boolean;
  detail?: SkillDetailPayload;
  detailLoading: boolean;
  busy: boolean;
  t: Translator;
  onToggleDetail: (skill: SkillListItem) => void;
  onToggleGlobal: (skill: SkillListItem, enabled: boolean) => void;
  onSetOverride: (skill: SkillListItem, override: WorkspaceOverrideState) => void;
  onOpenDir: (dirPath: string) => void;
  onRequestUninstall: (skill: SkillListItem) => void;
}) {
  const [overrideMenuOpen, setOverrideMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const overrideLabel = t(`skills.override.mode.${skill.workspaceOverride}`);

  const targetDir = skill.baseDir ?? skill.entryPath;
  const hasSecondaryActions = Boolean(targetDir) || skill.removable;

  return (
    <div className={`dsm-item ${skill.enabled ? '' : 'is-muted'}`.trim()}>
      <div className="dsm-row">
        <button
          type="button"
          className="dsm-row-trigger"
          aria-expanded={expanded}
          onClick={() => onToggleDetail(skill)}
        >
          <span className="dsm-row-title-line">
            <span className="dsm-row-title">{skill.name}</span>
            {skill.isSymlink ? <Tag tone="outline">{t('skills.badge.symlink')}</Tag> : null}
            {skill.shadowed && skill.shadowedBy ? (
              <Tag tone="outline">{t('skills.badge.shadowed', { by: skill.shadowedBy })}</Tag>
            ) : null}
            {selectedWorkspace && skill.workspaceOverride !== 'inherit' ? (
              <Tag tone="outline">{overrideLabel}</Tag>
            ) : null}
          </span>
          <span className="dsm-row-desc">
            {skill.description || t('skills.detail.emptyBody')}
          </span>
        </button>

        <div className="dsm-row-controls">
          {selectedWorkspace ? (
            <Menu
              open={overrideMenuOpen}
              onClose={() => setOverrideMenuOpen(false)}
              portal
              align="end"
              selectedId={skill.workspaceOverride}
              items={[
                {
                  id: 'inherit',
                  label: `${t('skills.override.mode.inherit')} (${
                    skill.globalEnabled ? t('common.enabled') : t('common.disabled')
                  })`,
                },
                { id: 'enabled', label: t('skills.override.mode.enabled') },
                { id: 'disabled', label: t('skills.override.mode.disabled') },
              ]}
              onSelect={(id) => {
                setOverrideMenuOpen(false);
                onSetOverride(skill, id as WorkspaceOverrideState);
              }}
              anchor={
                <button
                  type="button"
                  className="dsm-selector is-compact"
                  disabled={busy}
                  aria-haspopup="menu"
                  aria-expanded={overrideMenuOpen}
                  aria-label={`${skill.name}: ${overrideLabel}`}
                  onClick={() => setOverrideMenuOpen((v) => !v)}
                >
                  <span className="dsm-selector-label">{overrideLabel}</span>
                  <IconChevronDownOutlineRegular size={13} aria-hidden="true" />
                </button>
              }
            />
          ) : (
            <Switch
              checked={skill.enabled}
              disabled={busy}
              label={skill.name}
              onChange={(next) => onToggleGlobal(skill, next)}
            />
          )}

          {hasSecondaryActions ? (
            <Menu
              open={moreMenuOpen}
              onClose={() => setMoreMenuOpen(false)}
              portal
              align="end"
              anchor={
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={t('skills.inspect')}
                  aria-haspopup="menu"
                  aria-expanded={moreMenuOpen}
                  icon={<IconEllipsisOutlineRegular size={15} />}
                  onClick={() => setMoreMenuOpen((v) => !v)}
                />
              }
            >
              <MenuItemButton
                icon={<IconInfoOutlineRegular size={14} />}
                onSelect={() => {
                  setMoreMenuOpen(false);
                  onToggleDetail(skill);
                }}
              >
                {t('skills.inspect')}
              </MenuItemButton>
              {targetDir ? (
                <MenuItemButton
                  icon={<IconFolderOpenOutlineRegular size={14} />}
                  onSelect={() => {
                    setMoreMenuOpen(false);
                    onOpenDir(targetDir);
                  }}
                >
                  {t('skills.openDir')}
                </MenuItemButton>
              ) : null}
              {skill.removable ? (
                <MenuItemButton
                  danger
                  icon={<IconTrashOutlineRegular size={14} />}
                  onSelect={() => {
                    setMoreMenuOpen(false);
                    onRequestUninstall(skill);
                  }}
                >
                  {t('skills.uninstall.action')}
                </MenuItemButton>
              ) : null}
            </Menu>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div className="dsm-drawer">
          <div className="dsm-drawer-row">
            <span className="dsm-mono">{skill.path ?? skill.source}</span>
            {skill.isSymlink && skill.symlinkTarget ? (
              <span className="dsm-row-meta">
                <IconLinkOutlineRegular size={12} /> {skill.symlinkTarget}
              </span>
            ) : null}
          </div>

          {skill.whenToUse ? <div>{skill.whenToUse}</div> : null}

          {detailLoading ? (
            <div className="dsm-row-meta">{t('common.loading')}</div>
          ) : detail ? (
            <>
              <div className="dsm-chips">
                {detail.invocation.userInvocable ? <span className="dsm-chip">/{skill.name}</span> : null}
                {detail.files.map((file) => (
                  <span key={file} className="dsm-chip">
                    {file}
                  </span>
                ))}
              </div>
              {detail.content ? <pre className="dsm-pre">{detail.content}</pre> : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function SkillsSettingsPage({ ctx, t }: { ctx: any; t: Translator }) {
  const [activeView, setActiveView] = useState<SkillPageView>('installed');
  const [catalog, setCatalog] = useState<SkillCatalogResponse | null>(null);
  const [selectedWorkspace, setSelectedWorkspace] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const [scopeMenuOpen, setScopeMenuOpen] = useState(false);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<SkillFilterTab>('all');
  const [query, setQuery] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [detailMap, setDetailMap] = useState<Record<string, SkillDetailPayload>>({});
  const [detailLoading, setDetailLoading] = useState<string | null>(null);
  const [uninstallTarget, setUninstallTarget] = useState<SkillListItem | null>(null);

  // Add workspace modal
  const [showAddWs, setShowAddWs] = useState(false);
  const [newWsPath, setNewWsPath] = useState('');
  const [newWsTitle, setNewWsTitle] = useState('');

  // Integrated Skill Market state (server-side paginated)
  const pageTopRef = useRef<HTMLDivElement | null>(null);
  const marketForceRefreshRef = useRef(false);
  const [marketPageData, setMarketPageData] = useState<MarketSkillPageResponse | null>(null);
  const [marketSources, setMarketSources] = useState<MarketRepository[] | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketLoaded, setMarketLoaded] = useState(false);
  const [marketReloadSeq, setMarketReloadSeq] = useState(0);
  const [marketPage, setMarketPage] = useState(1);
  const [marketFilter, setMarketFilter] = useState('all');
  const [marketFilterMenuOpen, setMarketFilterMenuOpen] = useState(false);
  const [marketQuery, setMarketQuery] = useState('');
  const [debouncedMarketQuery, setDebouncedMarketQuery] = useState('');
  const [marketLoadError, setMarketLoadError] = useState('');
  const [marketActionError, setMarketActionError] = useState('');
  const [staleHost, setStaleHost] = useState(false);
  const [marketBusy, setMarketBusy] = useState<string | null>(null);
  const [showSourcesModal, setShowSourcesModal] = useState(false);
  const [sourceRepoInput, setSourceRepoInput] = useState('');
  const [sourceDirInput, setSourceDirInput] = useState('');
  const [sourceModalError, setSourceModalError] = useState('');

  const pushToast = useCallback((text: string, tone: 'default' | 'success' = 'success') => {
    setToast({ seq: Date.now(), text, tone });
  }, []);

  const refreshMarket = useCallback((force = false) => {
    if (force) marketForceRefreshRef.current = true;
    setMarketReloadSeq((seq) => seq + 1);
  }, []);

  useEffect(() => {
    const trimmed = marketQuery.trim();
    if (!trimmed) {
      setDebouncedMarketQuery('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedMarketQuery(trimmed);
    }, 200);
    return () => clearTimeout(timer);
  }, [marketQuery]);

  useEffect(() => {
    setMarketPage(1);
  }, [debouncedMarketQuery, marketFilter]);

  const loadCatalog = useCallback(
    async (workspacePath: string | null, signal?: AbortSignal) => {
      try {
        const res = await rpc<SkillCatalogResponse>(
          ctx,
          'listSkills',
          workspacePath ? { workspacePath } : {},
          signal,
        );
        if (signal?.aborted) return;
        setCatalog(res);
        setError('');
      } catch (cause) {
        if (signal?.aborted) return;
        setError(cause instanceof Error ? cause.message : t('errors.loadSkills'));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [ctx, t],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setExpandedKey(null);
    setUninstallTarget(null);
    void loadCatalog(selectedWorkspace, controller.signal);
    return () => controller.abort();
  }, [loadCatalog, selectedWorkspace]);

  useEffect(() => {
    if (activeView !== 'market' && !marketLoaded) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const forceRefresh = marketForceRefreshRef.current;
    marketForceRefreshRef.current = false;
    setMarketLoading(true);
    setMarketLoadError('');
    void Promise.all([
      rpc<MarketSkillPageResponse>(
        ctx,
        'listMarketSkillsPage',
        {
          page: marketPage,
          pageSize: MARKET_PAGE_SIZE,
          source: marketFilter,
          query: debouncedMarketQuery,
          ...(forceRefresh ? { refresh: true } : {}),
        },
        signal,
      ),
      rpc<MarketRepository[]>(ctx, 'listMarketRepositories', {}, signal),
    ]).then(
      ([pageRes, customSources]) => {
        if (signal.aborted) return;
        setMarketPageData(pageRes);
        if (pageRes.page !== marketPage) setMarketPage(pageRes.page);
        setMarketSources(customSources);
        setStaleHost(false);
        setMarketLoaded(true);
        setMarketLoading(false);
      },
      (cause: unknown) => {
        if (signal.aborted) return;
        if (
          isMissingMarketEndpoint(cause, 'listMarketSkillsPage') ||
          isMissingMarketEndpoint(cause, 'listMarketRepositories')
        ) {
          setStaleHost(true);
          setMarketSources(null);
        } else {
          setMarketLoadError(errorMessage(cause));
        }
        setMarketLoaded(true);
        setMarketLoading(false);
      },
    );
    return () => controller.abort();
  }, [activeView, ctx, debouncedMarketQuery, marketFilter, marketLoaded, marketPage, marketReloadSeq]);

  const activeWorkspace = useMemo(
    () => catalog?.workspaces.find((w) => w.path === selectedWorkspace) ?? null,
    [catalog?.workspaces, selectedWorkspace],
  );

  const handleToggleGlobal = useCallback(
    async (skill: SkillListItem, enabled: boolean) => {
      setBusyKey(skill.key);
      setError('');
      try {
        const next = await rpc<SkillCatalogResponse>(ctx, 'toggleSkill', {
          key: skill.key,
          enabled,
          workspacePath: null,
        });
        setCatalog(next);
        setDetailMap((prev) => {
          const copy = { ...prev };
          delete copy[skill.key];
          return copy;
        });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('errors.save'));
      } finally {
        setBusyKey(null);
      }
    },
    [ctx, t],
  );

  const handleSetOverride = useCallback(
    async (skill: SkillListItem, override: WorkspaceOverrideState) => {
      if (!selectedWorkspace) return;
      setBusyKey(skill.key);
      setError('');
      try {
        const next = await rpc<SkillCatalogResponse>(ctx, 'setSkillOverride', {
          key: skill.key,
          workspacePath: selectedWorkspace,
          override,
          workspaceTitle: activeWorkspace?.title,
        });
        setCatalog(next);
        setDetailMap((prev) => {
          const copy = { ...prev };
          delete copy[skill.key];
          return copy;
        });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('errors.save'));
      } finally {
        setBusyKey(null);
      }
    },
    [activeWorkspace?.title, ctx, selectedWorkspace, t],
  );

  const handleResetWorkspace = useCallback(async () => {
    if (!selectedWorkspace) return;
    setBusyKey('__reset_ws__');
    setError('');
    try {
      const next = await rpc<SkillCatalogResponse>(ctx, 'resetWorkspace', {
        workspacePath: selectedWorkspace,
      });
      setCatalog(next);
      pushToast(t('skills.scope.resetDone'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.save'));
    } finally {
      setBusyKey(null);
    }
  }, [ctx, pushToast, selectedWorkspace, t]);

  const handleAddWorkspace = useCallback(async () => {
    const trimmed = newWsPath.trim();
    if (!trimmed) return;
    setBusyKey('__add_ws__');
    setError('');
    try {
      const next = await rpc<SkillCatalogResponse>(ctx, 'addWorkspace', {
        path: trimmed,
        title: newWsTitle.trim() || undefined,
      });
      setCatalog(next);
      setSelectedWorkspace(next.workspacePath);
      setNewWsPath('');
      setNewWsTitle('');
      setShowAddWs(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.save'));
    } finally {
      setBusyKey(null);
    }
  }, [ctx, newWsPath, newWsTitle, t]);

  const handleUninstall = useCallback(async () => {
    if (!uninstallTarget) return;
    const skill = uninstallTarget;
    setBusyKey(skill.key);
    setError('');
    try {
      const res = await rpc<{ removedPath: string; wasSymlink: boolean; catalog: SkillCatalogResponse }>(
        ctx,
        'uninstallSkill',
        { key: skill.key, workspacePath: selectedWorkspace },
      );
      setCatalog(res.catalog);
      setUninstallTarget(null);
      if (expandedKey === skill.key) setExpandedKey(null);
      if (marketLoaded) refreshMarket();
      pushToast(
        res.wasSymlink
          ? t('skills.uninstall.doneSymlink', { name: skill.name })
          : t('skills.uninstall.done', { name: skill.name }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.uninstall'));
    } finally {
      setBusyKey(null);
    }
  }, [ctx, expandedKey, marketLoaded, pushToast, refreshMarket, selectedWorkspace, t, uninstallTarget]);

  const handleToggleDetail = useCallback(
    async (skill: SkillListItem) => {
      if (expandedKey === skill.key) {
        setExpandedKey(null);
        return;
      }
      setExpandedKey(skill.key);
      if (detailMap[skill.key]) return;
      setDetailLoading(skill.key);
      try {
        const detail = await rpc<SkillDetailPayload>(ctx, 'skillDetail', {
          key: skill.key,
          workspacePath: selectedWorkspace,
        });
        setDetailMap((prev) => ({ ...prev, [skill.key]: detail }));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('errors.loadSkills'));
      } finally {
        setDetailLoading(null);
      }
    },
    [ctx, detailMap, expandedKey, selectedWorkspace, t],
  );

  const handleOpenDir = useCallback(
    async (dirPath: string) => {
      try {
        await rpc(ctx, 'openSkillDirectory', { path: dirPath, workspacePath: selectedWorkspace });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('errors.openDir'));
      }
    },
    [ctx, selectedWorkspace, t],
  );

  const filteredSkills = useMemo(() => {
    const list = catalog?.skills ?? [];
    const needle = query.trim().toLowerCase();
    return list.filter((skill) => {
      if (filterTab === 'workspace' && skill.group !== 'workspace') return false;
      if (filterTab === 'user' && skill.group !== 'user') return false;
      if (filterTab === 'builtin' && skill.group !== 'builtin') return false;
      if (filterTab === 'disabled' && skill.enabled) return false;
      if (!needle) return true;
      return (
        skill.name.toLowerCase().includes(needle) ||
        skill.description.toLowerCase().includes(needle) ||
        skill.source.toLowerCase().includes(needle) ||
        (skill.path?.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [catalog?.skills, filterTab, query]);

  const groupedSkills = useMemo(() => {
    const groups: Array<{ id: 'workspace' | 'user' | 'builtin'; items: SkillListItem[] }> = [
      { id: 'workspace', items: [] },
      { id: 'user', items: [] },
      { id: 'builtin', items: [] },
    ];
    const map = new Map(groups.map((g) => [g.id, g.items]));
    for (const item of filteredSkills) {
      map.get(item.group)?.push(item);
    }
    return groups.filter((g) => g.items.length > 0);
  }, [filteredSkills]);

  const handleInstallMarketSkill = useCallback(
    async (item: MarketSkill) => {
      if (marketBusy !== null || staleHost) return;
      setMarketBusy(item.id);
      setMarketActionError('');
      try {
        const result = await rpc<{ name: string }>(ctx, 'installMarketSkill', { id: item.id });
        setMarketPageData((current) =>
          current
            ? {
                ...current,
                items: current.items.map((skill) =>
                  skill.id === item.id || skill.name === result.name ? { ...skill, installed: true } : skill,
                ),
              }
            : null,
        );
        pushToast(t('market.installDone', { name: result.name }));
        refreshMarket();
        void loadCatalog(selectedWorkspace);
      } catch (cause) {
        if (isMissingMarketEndpoint(cause, 'installMarketSkill')) setStaleHost(true);
        else setMarketActionError(errorMessage(cause));
      } finally {
        setMarketBusy(null);
      }
    },
    [ctx, loadCatalog, marketBusy, pushToast, refreshMarket, selectedWorkspace, staleHost, t],
  );

  const handleAddMarketSource = useCallback(async () => {
    if (marketBusy !== null || staleHost || !sourceRepoInput.trim()) return;
    setMarketBusy('__add_source__');
    setSourceModalError('');
    setMarketActionError('');
    try {
      const source = await rpc<MarketRepository>(ctx, 'addMarketRepository', {
        repository: sourceRepoInput,
        directory: sourceDirInput,
      });
      setSourceRepoInput('');
      setSourceDirInput('');
      setMarketFilter(source.id);
      setMarketQuery('');
      setShowSourcesModal(false);
      pushToast(t('market.sourceAdded', { count: source.skills.length }));
      refreshMarket();
    } catch (cause) {
      if (isMissingMarketEndpoint(cause, 'addMarketRepository')) {
        setStaleHost(true);
        setShowSourcesModal(false);
      } else {
        setSourceModalError(errorMessage(cause));
      }
    } finally {
      setMarketBusy(null);
    }
  }, [ctx, marketBusy, pushToast, refreshMarket, sourceDirInput, sourceRepoInput, staleHost, t]);

  const handleRemoveMarketSource = useCallback(
    async (sourceId: string) => {
      if (marketBusy !== null || staleHost) return;
      setMarketBusy(sourceId);
      setSourceModalError('');
      setMarketActionError('');
      try {
        await rpc(ctx, 'removeMarketRepository', { id: sourceId });
        if (marketFilter === sourceId) setMarketFilter('all');
        refreshMarket();
      } catch (cause) {
        if (isMissingMarketEndpoint(cause, 'removeMarketRepository')) {
          setStaleHost(true);
          setShowSourcesModal(false);
        } else {
          setSourceModalError(errorMessage(cause));
        }
      } finally {
        setMarketBusy(null);
      }
    },
    [ctx, marketBusy, marketFilter, refreshMarket, staleHost],
  );

  const marketSourceNames = useMemo(() => {
    const names = new Map<string, string>(Object.entries(BUILTIN_MARKET_SOURCES));
    for (const source of marketSources ?? []) {
      names.set(source.id, [source.repository, source.directory].filter(Boolean).join(' / '));
    }
    return names;
  }, [marketSources]);

  const activeMarketFilter = marketSourceNames.has(marketFilter) ? marketFilter : 'all';
  const marketFilterLabel =
    activeMarketFilter === 'all' ? t('skills.filter.all') : (marketSourceNames.get(activeMarketFilter) ?? t('skills.filter.all'));

  const marketItems = staleHost ? [] : (marketPageData?.items ?? []);
  const marketTotal = staleHost ? 0 : (marketPageData?.total ?? 0);
  const marketTotalPages = staleHost ? 1 : (marketPageData?.totalPages ?? 1);
  const paginationSlots = useMemo(
    () => buildPaginationRange(marketPage, marketTotalPages),
    [marketPage, marketTotalPages],
  );

  const handleChangeMarketPage = useCallback((nextPage: number) => {
    setMarketPage(nextPage);
    pageTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const filterLabel = t(`skills.filter.${filterTab}`);
  const summary = catalog?.summary;

  return (
    <div ref={pageTopRef} className="dsm" data-testid="dsh-skill-manager-skills">
      {/* Row 1: View switch (Installed / Skill Market) + contextual right control */}
      <div className="dsm-row">
        <SegmentedControl
          label={t('skills.title')}
          value={activeView}
          onChange={setActiveView}
          options={[
            { value: 'installed', label: t('market.localTitle') },
            { value: 'market', label: t('market.title') },
          ]}
        />

        <div className="dsm-row-controls">
          {activeView === 'installed' ? (
            <>
              {selectedWorkspace && (summary?.overrideCount ?? 0) > 0 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busyKey === '__reset_ws__'}
                  onClick={() => void handleResetWorkspace()}
                >
                  {t('skills.scope.resetAll', { count: summary?.overrideCount ?? 0 })}
                </Button>
              ) : null}

              <Menu
                open={scopeMenuOpen}
                onClose={() => setScopeMenuOpen(false)}
                portal
                align="end"
                anchor={
                  <button
                    type="button"
                    className="dsm-selector"
                    disabled={loading}
                    aria-haspopup="menu"
                    aria-expanded={scopeMenuOpen}
                    aria-label={t('skills.scope.label')}
                    onClick={() => setScopeMenuOpen((v) => !v)}
                  >
                    <span className="dsm-selector-inner">
                      {activeWorkspace ? (
                        <IconFolderOpenOutlineRegular size={14} aria-hidden="true" />
                      ) : (
                        <IconGlobeOutlineRegular size={14} aria-hidden="true" />
                      )}
                      <span className="dsm-selector-label">
                        {activeWorkspace ? activeWorkspace.title : t('skills.scope.global')}
                      </span>
                    </span>
                    <IconChevronDownOutlineRegular size={14} aria-hidden="true" />
                  </button>
                }
              >
                <MenuItemButton
                  selected={selectedWorkspace === null}
                  icon={<IconGlobeOutlineRegular size={14} />}
                  onSelect={() => {
                    setScopeMenuOpen(false);
                    setSelectedWorkspace(null);
                  }}
                >
                  {t('skills.scope.global')}
                </MenuItemButton>

                {(catalog?.workspaces ?? []).map((ws) => (
                  <MenuItemButton
                    key={ws.canonicalKey}
                    selected={selectedWorkspace === ws.path}
                    icon={<IconFolderOpenOutlineRegular size={14} />}
                    onSelect={() => {
                      setScopeMenuOpen(false);
                      setSelectedWorkspace(ws.path);
                    }}
                  >
                    <span className="dsm-menu-item-col">
                      <span>
                        {ws.title}
                        {ws.overrideCount > 0 ? ` (${ws.overrideCount})` : ''}
                      </span>
                      <span className="dsm-menu-item-sub">{ws.path}</span>
                    </span>
                  </MenuItemButton>
                ))}

                <MenuItemButton
                  icon={<IconProjectAddOutlineRegular size={14} />}
                  onSelect={() => {
                    setScopeMenuOpen(false);
                    setShowAddWs(true);
                  }}
                >
                  {t('skills.scope.addWorkspace')}
                </MenuItemButton>
              </Menu>
            </>
          ) : (
            <button
              type="button"
              className="dsm-action-pill"
              disabled={staleHost || !marketSources}
              onClick={() => {
                setSourceModalError('');
                setShowSourcesModal(true);
              }}
            >
              {t('market.manageSources')}
              {marketSources && marketSources.length > 0 ? ` (${marketSources.length})` : ''}
            </button>
          )}
        </div>
      </div>

      {activeView === 'installed' ? (
        <>
          {/* Row 2: Compact search, filter selector pill, and refresh */}
          <div className="dsm-toolbar">
            <div className="dsm-toolbar-left">
              <Input
                type="search"
                className="dsm-search"
                icon={<IconSearchOutlineRegular size={14} />}
                placeholder={t('skills.searchPlaceholder')}
                aria-label={t('skills.searchPlaceholder')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />

              <Menu
                open={filterMenuOpen}
                onClose={() => setFilterMenuOpen(false)}
                portal
                align="start"
                selectedId={filterTab}
                items={[
                  { id: 'all', label: t('skills.filter.all') },
                  ...(selectedWorkspace ? [{ id: 'workspace', label: t('skills.filter.workspace') }] : []),
                  { id: 'user', label: t('skills.filter.user') },
                  { id: 'builtin', label: t('skills.filter.builtin') },
                  { id: 'disabled', label: t('skills.filter.disabled') },
                ]}
                onSelect={(id) => {
                  setFilterMenuOpen(false);
                  setFilterTab(id as SkillFilterTab);
                }}
                anchor={
                  <button
                    type="button"
                    className="dsm-selector is-compact"
                    aria-haspopup="menu"
                    aria-expanded={filterMenuOpen}
                    onClick={() => setFilterMenuOpen((v) => !v)}
                  >
                    <span className="dsm-selector-label">{filterLabel}</span>
                    <IconChevronDownOutlineRegular size={13} aria-hidden="true" />
                  </button>
                }
              />
            </div>

            <div className="dsm-toolbar-right">
              <Tooltip label={t('common.refresh')} side="bottom" portal>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={loading}
                  aria-label={t('common.refresh')}
                  icon={
                    loading ? (
                      <IconLoadingOutlineRegular size={14} className="dsm-spin" />
                    ) : (
                      <IconRefreshOutlineRegular size={14} />
                    )
                  }
                  onClick={() => {
                    setLoading(true);
                    void loadCatalog(selectedWorkspace);
                  }}
                />
              </Tooltip>
            </div>
          </div>

          {error ? (
            <div className="dsm-inline-alert" role="alert">
              <IconWarningOutlineRegular size={14} />
              <span>{error}</span>
            </div>
          ) : null}

          {catalog && catalog.diagnostics.length > 0 ? (
            <div className="dsm-inline-alert" role="status">
              <IconWarningOutlineRegular size={14} />
              <span>
                {t('skills.diagnostics.title', { count: catalog.diagnostics.length })}:{' '}
                {catalog.diagnostics.map((d) => `${d.path} (${d.message})`).join(' · ')}
              </span>
            </div>
          ) : null}

          {/* Flat hairline-separated skill rows */}
          {loading && !catalog ? (
            <div className="dsm-empty">{t('common.loading')}</div>
          ) : groupedSkills.length === 0 ? (
            <div className="dsm-empty">{t('skills.empty')}</div>
          ) : (
            groupedSkills.map((group) => (
              <React.Fragment key={group.id}>
                {groupedSkills.length > 1 ? (
                  <div className="dsm-group-heading">
                    {t(`skills.group.${group.id}`)} ({group.items.length})
                  </div>
                ) : null}
                <div className="dsm-list">
                  {group.items.map((skill) => (
                    <SkillRow
                      key={skill.key}
                      skill={skill}
                      selectedWorkspace={selectedWorkspace}
                      expanded={expandedKey === skill.key}
                      detail={detailMap[skill.key]}
                      detailLoading={detailLoading === skill.key}
                      busy={busyKey === skill.key}
                      t={t}
                      onToggleDetail={(s) => void handleToggleDetail(s)}
                      onToggleGlobal={(s, en) => void handleToggleGlobal(s, en)}
                      onSetOverride={(s, ov) => void handleSetOverride(s, ov)}
                      onOpenDir={(p) => void handleOpenDir(p)}
                      onRequestUninstall={(s) => setUninstallTarget(s)}
                    />
                  ))}
                </div>
              </React.Fragment>
            ))
          )}
        </>
      ) : (
        <>
          {/* Market toolbar: matches Installed toolbar */}
          <div className="dsm-toolbar">
            <div className="dsm-toolbar-left">
              <Input
                type="search"
                className="dsm-search"
                icon={<IconSearchOutlineRegular size={14} />}
                placeholder={t('market.search')}
                aria-label={t('market.search')}
                value={marketQuery}
                onChange={(e) => setMarketQuery(e.target.value)}
              />

              <Menu
                open={marketFilterMenuOpen}
                onClose={() => setMarketFilterMenuOpen(false)}
                portal
                align="end"
                selectedId={activeMarketFilter}
                items={[
                  { id: 'all', label: t('skills.filter.all') },
                  ...[...marketSourceNames].map(([id, label]) => ({ id, label })),
                ]}
                onSelect={(id) => {
                  setMarketFilterMenuOpen(false);
                  setMarketFilter(id);
                }}
                anchor={
                  <button
                    type="button"
                    className="dsm-selector is-compact"
                    aria-haspopup="menu"
                    aria-expanded={marketFilterMenuOpen}
                    aria-label={t('market.source')}
                    onClick={() => setMarketFilterMenuOpen((v) => !v)}
                  >
                    <span className="dsm-selector-label">{marketFilterLabel}</span>
                    <IconChevronDownOutlineRegular size={13} aria-hidden="true" />
                  </button>
                }
              />
            </div>

            <div className="dsm-toolbar-right">
              <Tooltip label={t('common.refresh')} side="bottom" portal>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={marketLoading || marketBusy !== null}
                  aria-label={t('common.refresh')}
                  icon={
                    marketLoading ? (
                      <IconLoadingOutlineRegular size={14} className="dsm-spin" />
                    ) : (
                      <IconRefreshOutlineRegular size={14} />
                    )
                  }
                  onClick={() => {
                    setMarketActionError('');
                    refreshMarket(true);
                  }}
                />
              </Tooltip>
            </div>
          </div>

          {staleHost || marketLoadError || marketActionError ? (
            <div
              className={staleHost ? 'dsm-market-notice' : 'dsm-inline-alert'}
              role={staleHost ? 'status' : 'alert'}
            >
              <IconWarningOutlineRegular size={14} />
              <span className="dsm-market-notice-text">
                {staleHost ? t('market.restartRequired') : marketActionError || marketLoadError}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={marketBusy !== null}
                onClick={() => {
                  setMarketActionError('');
                  refreshMarket(true);
                }}
              >
                {t('common.refresh')}
              </Button>
            </div>
          ) : null}

          {marketLoading && marketPageData === null && !marketLoadError && !staleHost ? (
            <div className="dsm-empty">{t('common.loading')}</div>
          ) : marketItems.length === 0 ? (
            <div className="dsm-empty">{t('market.empty')}</div>
          ) : (
            <>
              <div className="dsm-list" aria-busy={marketBusy !== null || marketLoading}>
                {marketItems.map((item) => (
                  <div key={item.id} className="dsm-item">
                    <div className="dsm-row">
                      <div className="dsm-row-text">
                        <span className="dsm-row-title-line">
                          <span className="dsm-row-title">{item.name}</span>
                          {item.source !== 'awesome-dsh-skills' ? (
                            <Tag tone="outline">{marketSourceNames.get(item.source) ?? item.source}</Tag>
                          ) : null}
                          {item.requiresAdaptation ? <Tag tone="outline">{t('market.adaptation')}</Tag> : null}
                        </span>
                        {item.description ? <span className="dsm-row-desc">{item.description}</span> : null}
                        <span className="dsm-market-meta">
                          <a
                            className="dsm-market-link dsm-mono"
                            href={marketSkillUrl(item)}
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            {item.revision
                              ? `${item.repository}@${item.revision.slice(0, 7)}`
                              : item.directory
                                ? `${item.repository} / ${item.directory}`
                                : item.repository}
                          </a>
                          {typeof item.stars === 'number' && item.stars > 0 ? (
                            <span className="dsm-row-meta">· ★ {formatStars(item.stars)}</span>
                          ) : null}
                        </span>
                      </div>

                      <div className="dsm-row-controls">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={staleHost || item.installed || marketBusy !== null}
                          onClick={() => void handleInstallMarketSkill(item)}
                        >
                          {item.installed
                            ? t('market.installed')
                            : marketBusy === item.id
                              ? t('common.loading')
                              : t('market.install')}
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {marketTotal > 0 ? (
                <nav className="dsm-pagination" aria-label={t('market.title')}>
                  <span className="dsm-row-meta">
                    {t('market.pageSummary', {
                      page: marketPage,
                      totalPages: marketTotalPages,
                      total: marketTotal,
                    })}
                  </span>

                  {marketTotalPages > 1 ? (
                    <div className="dsm-pagination-controls">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={marketLoading || marketPage <= 1}
                        onClick={() => handleChangeMarketPage(marketPage - 1)}
                      >
                        {t('market.prevPage')}
                      </Button>

                      <div className="dsm-pagination-pages">
                        {paginationSlots.map((slot, idx) =>
                          slot === 'ellipsis' ? (
                            <span key={`e-${idx}`} className="dsm-page-ellipsis" aria-hidden="true">
                              …
                            </span>
                          ) : (
                            <button
                              key={slot}
                              type="button"
                              className={`dsm-page-btn ${slot === marketPage ? 'is-active' : ''}`.trim()}
                              disabled={marketLoading || slot === marketPage}
                              aria-current={slot === marketPage ? 'page' : undefined}
                              onClick={() => handleChangeMarketPage(slot)}
                            >
                              {slot}
                            </button>
                          ),
                        )}
                      </div>

                      <Button
                        variant="outline"
                        size="sm"
                        disabled={marketLoading || marketPage >= marketTotalPages}
                        onClick={() => handleChangeMarketPage(marketPage + 1)}
                      >
                        {t('market.nextPage')}
                      </Button>
                    </div>
                  ) : null}
                </nav>
              ) : null}
            </>
          )}
        </>
      )}

      {/* Manage Market Sources Modal */}
      <Modal
        open={showSourcesModal}
        onClose={() => setShowSourcesModal(false)}
        title={t('market.manageSources')}
        closeLabel={t('common.cancel')}
        footer={
          <>
            <Button variant="outline" onClick={() => setShowSourcesModal(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={marketBusy !== null || !sourceRepoInput.trim()}
              onClick={() => void handleAddMarketSource()}
            >
              {marketBusy === '__add_source__' ? t('common.loading') : t('market.addSource')}
            </Button>
          </>
        }
      >
        <div className="dsm-form">
          <div className="dsm-field">
            <label className="dsm-label">{t('market.repositoryLabel')}</label>
            <Input
              value={sourceRepoInput}
              placeholder="owner/repository"
              onChange={(e) => setSourceRepoInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && sourceRepoInput.trim()) void handleAddMarketSource();
              }}
            />
          </div>
          <div className="dsm-field">
            <label className="dsm-label">{t('market.directoryLabel')}</label>
            <Input
              value={sourceDirInput}
              placeholder="skills"
              onChange={(e) => setSourceDirInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && sourceRepoInput.trim()) void handleAddMarketSource();
              }}
            />
          </div>

          {sourceModalError ? (
            <div className="dsm-inline-alert" role="alert">
              <IconWarningOutlineRegular size={14} />
              <span>{sourceModalError}</span>
            </div>
          ) : null}

          {marketSources && marketSources.length > 0 ? (
            <div className="dsm-list dsm-source-list">
              {marketSources.map((source) => (
                <div key={source.id} className="dsm-row dsm-source-row">
                  <div className="dsm-row-text">
                    <span className="dsm-row-title">{marketSourceNames.get(source.id)}</span>
                    <span className="dsm-row-meta">
                      {source.revision.slice(0, 7)} · {t('market.sourceAdded', { count: source.skills.length })}
                    </span>
                  </div>
                  <div className="dsm-row-controls">
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<IconTrashOutlineRegular size={14} />}
                      disabled={marketBusy !== null}
                      onClick={() => void handleRemoveMarketSource(source.id)}
                    >
                      {t('market.removeSource')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </Modal>

      {/* Add Workspace Modal */}
      <Modal
        open={showAddWs}
        onClose={() => setShowAddWs(false)}
        title={t('skills.scope.addWorkspace')}
        closeLabel={t('common.cancel')}
        footer={
          <>
            <Button variant="outline" onClick={() => setShowAddWs(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!newWsPath.trim() || busyKey === '__add_ws__'}
              onClick={() => void handleAddWorkspace()}
            >
              {t('skills.scope.addConfirm')}
            </Button>
          </>
        }
      >
        <div className="dsm-form">
          <div className="dsm-field">
            <label className="dsm-label">{t('skills.scope.pathLabel')}</label>
            <Input
              value={newWsPath}
              placeholder={t('skills.scope.pathPlaceholder')}
              onChange={(e) => setNewWsPath(e.target.value)}
            />
          </div>
          <div className="dsm-field">
            <label className="dsm-label">{t('skills.scope.titleLabel')}</label>
            <Input
              value={newWsTitle}
              placeholder={t('skills.scope.titlePlaceholder')}
              onChange={(e) => setNewWsTitle(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {/* Confirm Uninstall Modal */}
      <Modal
        open={uninstallTarget !== null}
        onClose={() => setUninstallTarget(null)}
        tone="warning"
        title={t('skills.uninstall.action')}
        description={
          uninstallTarget
            ? `${uninstallTarget.name} — ${
                uninstallTarget.isSymlink ? t('skills.uninstall.confirmSymlink') : t('skills.uninstall.confirm')
              }`
            : undefined
        }
        closeLabel={t('common.cancel')}
        footer={
          <>
            <Button variant="outline" onClick={() => setUninstallTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={busyKey === uninstallTarget?.key}
              onClick={() => void handleUninstall()}
            >
              {uninstallTarget?.isSymlink ? t('skills.uninstall.confirmSymlink') : t('skills.uninstall.confirm')}
            </Button>
          </>
        }
      />

      {toast ? (
        <Toast key={toast.seq} text={toast.text} tone={toast.tone} onDone={() => setToast(null)} />
      ) : null}
    </div>
  );
}
