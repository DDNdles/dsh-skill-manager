import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Globe,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  WandSparkles,
  X,
} from 'lucide-react';
import type {
  SkillCatalogResponse,
  SkillDetailPayload,
  SkillListItem,
  WorkspaceEntry,
  WorkspaceOverrideState,
} from '../core/types.js';
import { rpc } from './rpc.js';

type Translator = (key: string, params?: Record<string, unknown>) => string;
type SkillFilterTab = 'all' | 'workspace' | 'user' | 'builtin' | 'disabled';

function WorkspaceScopeSelector({
  workspaces,
  selectedPath,
  disabled,
  t,
  onSelect,
}: {
  workspaces: WorkspaceEntry[];
  selectedPath: string | null;
  disabled?: boolean;
  t: Translator;
  onSelect: (workspacePath: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = workspaces.find((ws) => ws.path === selectedPath) ?? null;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="dsm-select-rich" ref={rootRef}>
      <button
        type="button"
        className="dsm-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('skills.scope.label')}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="dsm-select-trigger-main">
          <span className="dsm-select-trigger-icon" aria-hidden="true">
            {selected ? <FolderGit2 size={15} /> : <Globe size={15} />}
          </span>
          <span className="dsm-select-trigger-text">
            <span className="dsm-select-trigger-title">
              {selected ? selected.title : t('skills.scope.global')}
            </span>
            <span className="dsm-select-trigger-sub">
              {selected ? selected.path : t('skills.scope.globalSub')}
            </span>
          </span>
        </span>
        <ChevronDown size={14} className="dsm-select-chevron" aria-hidden="true" />
      </button>

      <div className="dsm-select-popover" role="listbox" hidden={!open}>
        <button
          type="button"
          role="option"
          aria-selected={selectedPath === null}
          className={`dsm-select-option ${selectedPath === null ? 'is-active' : ''}`.trim()}
          onClick={() => {
            setOpen(false);
            onSelect(null);
          }}
        >
          <span className="dsm-select-option-icon" aria-hidden="true">
            <Globe size={15} />
          </span>
          <span className="dsm-select-option-body">
            <span className="dsm-select-option-top">
              <span className="dsm-select-option-title">{t('skills.scope.global')}</span>
            </span>
            <span className="dsm-select-option-path">{t('skills.scope.globalSub')}</span>
          </span>
          {selectedPath === null ? (
            <span className="dsm-select-option-check" aria-hidden="true">
              <Check size={14} />
            </span>
          ) : null}
        </button>

        {workspaces.length > 0 ? (
          <div className="dsm-select-group-label">{t('skills.scope.workspacesHeading')}</div>
        ) : null}

        {workspaces.map((ws) => {
          const active = selectedPath === ws.path;
          return (
            <button
              key={ws.canonicalKey}
              type="button"
              role="option"
              aria-selected={active}
              className={`dsm-select-option ${active ? 'is-active' : ''}`.trim()}
              onClick={() => {
                setOpen(false);
                onSelect(ws.path);
              }}
            >
              <span className="dsm-select-option-icon" aria-hidden="true">
                <FolderGit2 size={15} />
              </span>
              <span className="dsm-select-option-body">
                <span className="dsm-select-option-top">
                  <span className="dsm-select-option-title">{ws.title}</span>
                  {ws.overrideCount > 0 ? (
                    <span className="dsm-badge dsm-badge-blue">
                      {t('skills.scope.overrideBadge', { count: ws.overrideCount })}
                    </span>
                  ) : null}
                  {ws.projectSkillCount > 0 ? (
                    <span className="dsm-badge dsm-badge-neutral">
                      {t('skills.scope.localBadge', { count: ws.projectSkillCount })}
                    </span>
                  ) : null}
                  {!ws.exists ? (
                    <span className="dsm-badge dsm-badge-amber">{t('skills.scope.missingDir')}</span>
                  ) : null}
                </span>
                <span className="dsm-select-option-path">{ws.path}</span>
              </span>
              {active ? (
                <span className="dsm-select-option-check" aria-hidden="true">
                  <Check size={14} />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function SkillsSettingsPage({ ctx, t }: { ctx: any; t: Translator }) {
  const [catalog, setCatalog] = useState<SkillCatalogResponse | null>(null);
  const [selectedWorkspace, setSelectedWorkspace] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [filterTab, setFilterTab] = useState<SkillFilterTab>('all');
  const [query, setQuery] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [detailMap, setDetailMap] = useState<Record<string, SkillDetailPayload>>({});
  const [detailLoading, setDetailLoading] = useState<string | null>(null);
  const [confirmUninstallKey, setConfirmUninstallKey] = useState<string | null>(null);

  // Add custom workspace inline form
  const [showAddWs, setShowAddWs] = useState(false);
  const [newWsPath, setNewWsPath] = useState('');
  const [newWsTitle, setNewWsTitle] = useState('');

  // Create new skill inline form
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createWhen, setCreateWhen] = useState('');
  const [createBody, setCreateBody] = useState('');
  const [createTarget, setCreateTarget] = useState<'user' | 'workspace'>('user');
  const [createModelInvocable, setCreateModelInvocable] = useState(true);
  const [createUserInvocable, setCreateUserInvocable] = useState(true);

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
    setConfirmUninstallKey(null);
    void loadCatalog(selectedWorkspace, controller.signal);
    return () => controller.abort();
  }, [loadCatalog, selectedWorkspace]);

  const activeWorkspace = useMemo(
    () => catalog?.workspaces.find((w) => w.path === selectedWorkspace) ?? null,
    [catalog?.workspaces, selectedWorkspace],
  );

  const handleToggleSkill = useCallback(
    async (skill: SkillListItem, enabled: boolean) => {
      setBusyKey(skill.key);
      setError('');
      setNotice('');
      try {
        const next = await rpc<SkillCatalogResponse>(ctx, 'toggleSkill', {
          key: skill.key,
          enabled,
          workspacePath: selectedWorkspace,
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

  const handleSetOverride = useCallback(
    async (skill: SkillListItem, override: WorkspaceOverrideState) => {
      if (!selectedWorkspace) return;
      setBusyKey(skill.key);
      setError('');
      setNotice('');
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
      setNotice(t('skills.scope.resetDone'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.save'));
    } finally {
      setBusyKey(null);
    }
  }, [ctx, selectedWorkspace, t]);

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

  const handleUninstall = useCallback(
    async (skill: SkillListItem) => {
      setBusyKey(skill.key);
      setError('');
      setNotice('');
      try {
        const res = await rpc<{ removedPath: string; wasSymlink: boolean; catalog: SkillCatalogResponse }>(
          ctx,
          'uninstallSkill',
          {
            key: skill.key,
            workspacePath: selectedWorkspace,
          },
        );
        setCatalog(res.catalog);
        setConfirmUninstallKey(null);
        if (expandedKey === skill.key) setExpandedKey(null);
        setNotice(
          res.wasSymlink
            ? t('skills.uninstall.doneSymlink', { name: skill.name })
            : t('skills.uninstall.done', { name: skill.name }),
        );
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('errors.uninstall'));
      } finally {
        setBusyKey(null);
      }
    },
    [ctx, expandedKey, selectedWorkspace, t],
  );

  const handleCreateSkill = useCallback(async () => {
    setBusyKey('__create__');
    setError('');
    setNotice('');
    try {
      const res = await rpc<{ createdPath: string; catalog: SkillCatalogResponse }>(ctx, 'createSkill', {
        name: createName.trim(),
        description: createDesc.trim(),
        whenToUse: createWhen.trim() || undefined,
        content: createBody,
        target: selectedWorkspace ? createTarget : 'user',
        workspacePath: selectedWorkspace ?? undefined,
        modelInvocable: createModelInvocable,
        userInvocable: createUserInvocable,
      });
      setCatalog(res.catalog);
      setShowCreate(false);
      setCreateName('');
      setCreateDesc('');
      setCreateWhen('');
      setCreateBody('');
      setNotice(t('skills.create.done', { path: res.createdPath }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.save'));
    } finally {
      setBusyKey(null);
    }
  }, [
    createBody,
    createDesc,
    createModelInvocable,
    createName,
    createTarget,
    createUserInvocable,
    createWhen,
    ctx,
    selectedWorkspace,
    t,
  ]);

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

  const summary = catalog?.summary;

  return (
    <div className="dsm dsm-page" data-testid="dsh-skill-manager-skills">
      <div className="dsm-header">
        <div className="dsm-header-text">
          <h2 className="dsm-title">{t('skills.title')}</h2>
          <p className="dsm-subtitle">{t('skills.subtitle')}</p>
        </div>
        <div className="dsm-actions">
          <button
            type="button"
            className="dsm-btn dsm-btn-sm dsm-btn-primary"
            onClick={() => {
              setCreateTarget(selectedWorkspace ? 'workspace' : 'user');
              setShowCreate((v) => !v);
            }}
          >
            <Plus size={14} />
            {t('skills.create.open')}
          </button>
          {catalog?.roots.dshSkillsDir ? (
            <button
              type="button"
              className="dsm-btn dsm-btn-sm"
              onClick={() =>
                void handleOpenDir(
                  selectedWorkspace && catalog.roots.projectDshSkillsDir
                    ? catalog.roots.projectDshSkillsDir
                    : catalog.roots.dshSkillsDir,
                )
              }
            >
              <FolderOpen size={14} />
              {t('skills.openDir')}
            </button>
          ) : null}
          <button
            type="button"
            className="dsm-btn dsm-btn-sm dsm-btn-icon"
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
            disabled={loading}
            onClick={() => void loadCatalog(selectedWorkspace)}
          >
            <RefreshCw size={14} className={loading ? 'dsm-spin' : undefined} />
          </button>
        </div>
      </div>

      {error ? (
        <div className="dsm-banner dsm-banner-error">
          <span>{error}</span>
          <button type="button" className="dsm-btn dsm-btn-xs dsm-btn-ghost" onClick={() => setError('')}>
            <X size={13} />
          </button>
        </div>
      ) : null}

      {notice ? (
        <div className="dsm-banner dsm-banner-success">
          <span>{notice}</span>
          <button type="button" className="dsm-btn dsm-btn-xs dsm-btn-ghost" onClick={() => setNotice('')}>
            <X size={13} />
          </button>
        </div>
      ) : null}

      {/* Per-workspace scope switcher */}
      <div className="dsm-card">
        <div className="dsm-scope-row">
          <div className="dsm-scope-left">
            <span className="dsm-scope-label">{t('skills.scope.label')}</span>
            <WorkspaceScopeSelector
              workspaces={catalog?.workspaces ?? []}
              selectedPath={selectedWorkspace}
              disabled={loading}
              t={t}
              onSelect={(nextPath) => setSelectedWorkspace(nextPath)}
            />
          </div>
          <div className="dsm-actions">
            <button
              type="button"
              className="dsm-btn dsm-btn-sm"
              onClick={() => setShowAddWs((v) => !v)}
            >
              <FolderPlus size={14} />
              {t('skills.scope.addWorkspace')}
            </button>
          </div>
        </div>

        {showAddWs ? (
          <div className="dsm-detail">
            <div className="dsm-form-grid">
              <div className="dsm-field is-wide">
                <label className="dsm-field-label">{t('skills.scope.pathLabel')}</label>
                <input
                  type="text"
                  className="dsm-input"
                  value={newWsPath}
                  placeholder={t('skills.scope.pathPlaceholder')}
                  onChange={(e) => setNewWsPath(e.target.value)}
                />
              </div>
              <div className="dsm-field is-wide">
                <label className="dsm-field-label">{t('skills.scope.titleLabel')}</label>
                <input
                  type="text"
                  className="dsm-input"
                  value={newWsTitle}
                  placeholder={t('skills.scope.titlePlaceholder')}
                  onChange={(e) => setNewWsTitle(e.target.value)}
                />
              </div>
            </div>
            <div className="dsm-form-foot">
              <span />
              <div className="dsm-actions">
                <button type="button" className="dsm-btn dsm-btn-sm" onClick={() => setShowAddWs(false)}>
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="dsm-btn dsm-btn-sm dsm-btn-primary"
                  disabled={!newWsPath.trim() || busyKey === '__add_ws__'}
                  onClick={() => void handleAddWorkspace()}
                >
                  {t('skills.scope.addConfirm')}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {selectedWorkspace ? (
          <div className="dsm-scope-meta">
            <div>
              <strong>{t('skills.scope.workspaceModeHint')}</strong>{' '}
              <span className="dsm-scope-path">{selectedWorkspace}</span>
            </div>
            <div className="dsm-actions">
              {(summary?.overrideCount ?? 0) > 0 ? (
                <button
                  type="button"
                  className="dsm-btn dsm-btn-xs"
                  disabled={busyKey === '__reset_ws__'}
                  onClick={() => void handleResetWorkspace()}
                >
                  <RotateCcw size={12} />
                  {t('skills.scope.resetAll', { count: summary?.overrideCount ?? 0 })}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* Summary metrics */}
      <div className="dsm-stats">
        <div className="dsm-stat">
          <span className="dsm-stat-val">{summary?.total ?? 0}</span>
          <span className="dsm-stat-label">{t('skills.stats.total')}</span>
        </div>
        <div className="dsm-stat">
          <span className="dsm-stat-val is-ok">{summary?.enabled ?? 0}</span>
          <span className="dsm-stat-label">{t('skills.stats.enabled')}</span>
        </div>
        <div className="dsm-stat">
          <span className="dsm-stat-val">{summary?.disabled ?? 0}</span>
          <span className="dsm-stat-label">{t('skills.stats.disabled')}</span>
        </div>
        <div className="dsm-stat">
          <span className="dsm-stat-val is-accent">
            {selectedWorkspace ? summary?.overrideCount ?? 0 : catalog?.workspaces.length ?? 0}
          </span>
          <span className="dsm-stat-label">
            {selectedWorkspace ? t('skills.stats.overrides') : t('skills.stats.workspaces')}
          </span>
        </div>
      </div>

      {/* Create Skill Inline Form */}
      {showCreate ? (
        <div className="dsm-card">
          <div className="dsm-card-head">
            <h3 className="dsm-card-title">
              <WandSparkles size={15} />
              {t('skills.create.title')}
            </h3>
            <button type="button" className="dsm-btn dsm-btn-xs dsm-btn-ghost" onClick={() => setShowCreate(false)}>
              <X size={14} />
            </button>
          </div>
          <div className="dsm-card-body">
            <div className="dsm-form-grid">
              <div className="dsm-field">
                <label className="dsm-field-label">{t('skills.create.name')}</label>
                <input
                  type="text"
                  className="dsm-input"
                  value={createName}
                  placeholder="my-custom-skill"
                  onChange={(e) => setCreateName(e.target.value)}
                />
              </div>
              <div className="dsm-field">
                <label className="dsm-field-label">{t('skills.create.target')}</label>
                <div className="dsm-seg">
                  <button
                    type="button"
                    className={`dsm-seg-btn ${createTarget === 'user' || !selectedWorkspace ? 'is-active' : ''}`.trim()}
                    onClick={() => setCreateTarget('user')}
                  >
                    {t('skills.create.targetUser')}
                  </button>
                  <button
                    type="button"
                    className={`dsm-seg-btn ${createTarget === 'workspace' && selectedWorkspace ? 'is-active' : ''}`.trim()}
                    disabled={!selectedWorkspace}
                    onClick={() => setCreateTarget('workspace')}
                  >
                    {t('skills.create.targetWorkspace')}
                  </button>
                </div>
              </div>
              <div className="dsm-field is-wide">
                <label className="dsm-field-label">{t('skills.create.description')}</label>
                <input
                  type="text"
                  className="dsm-input"
                  value={createDesc}
                  placeholder={t('skills.create.descriptionPlaceholder')}
                  onChange={(e) => setCreateDesc(e.target.value)}
                />
              </div>
              <div className="dsm-field is-wide">
                <label className="dsm-field-label">{t('skills.create.whenToUse')}</label>
                <input
                  type="text"
                  className="dsm-input"
                  value={createWhen}
                  placeholder={t('skills.create.whenToUsePlaceholder')}
                  onChange={(e) => setCreateWhen(e.target.value)}
                />
              </div>
              <div className="dsm-field is-wide">
                <label className="dsm-field-label">{t('skills.create.content')}</label>
                <textarea
                  className="dsm-textarea is-mono"
                  value={createBody}
                  placeholder={t('skills.create.contentPlaceholder')}
                  onChange={(e) => setCreateBody(e.target.value)}
                />
              </div>
              <div className="dsm-field is-wide">
                <div className="dsm-check-row">
                  <label className="dsm-check">
                    <input
                      type="checkbox"
                      checked={createModelInvocable}
                      onChange={(e) => setCreateModelInvocable(e.target.checked)}
                    />
                    {t('skills.create.modelInvocable')}
                  </label>
                  <label className="dsm-check">
                    <input
                      type="checkbox"
                      checked={createUserInvocable}
                      onChange={(e) => setCreateUserInvocable(e.target.checked)}
                    />
                    {t('skills.create.userInvocable')}
                  </label>
                </div>
              </div>
            </div>
            <div className="dsm-form-foot">
              <span />
              <div className="dsm-actions">
                <button type="button" className="dsm-btn dsm-btn-sm" onClick={() => setShowCreate(false)}>
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="dsm-btn dsm-btn-sm dsm-btn-primary"
                  disabled={!createName.trim() || !createDesc.trim() || busyKey === '__create__'}
                  onClick={() => void handleCreateSkill()}
                >
                  {busyKey === '__create__' ? <Loader2 size={13} className="dsm-spin" /> : null}
                  {t('skills.create.submit')}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Search & filter bar */}
      <div className="dsm-toolbar">
        <div className="dsm-search-row">
          <div className="dsm-input-wrap">
            <span className="dsm-input-icon" aria-hidden="true">
              <Search size={14} />
            </span>
            <input
              type="text"
              className="dsm-input has-icon"
              value={query}
              placeholder={t('skills.searchPlaceholder')}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="dsm-tabs">
          {(
            [
              ['all', summary?.total ?? 0],
              ...(selectedWorkspace ? ([['workspace', summary?.workspaceSkills ?? 0]] as const) : []),
              ['user', summary?.userSkills ?? 0],
              ['builtin', summary?.builtinSkills ?? 0],
              ['disabled', summary?.disabled ?? 0],
            ] as Array<[SkillFilterTab, number]>
          ).map(([tab, count]) => (
            <button
              key={tab}
              type="button"
              className={`dsm-tab ${filterTab === tab ? 'is-active' : ''}`.trim()}
              onClick={() => setFilterTab(tab)}
            >
              <span>{t(`skills.filter.${tab}`)}</span>
              <span className="dsm-tab-count">{count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Grouped Skill List */}
      {loading && !catalog ? (
        <p className="dsm-empty">{t('skills.loading')}</p>
      ) : groupedSkills.length === 0 ? (
        <p className="dsm-empty">{t('skills.empty')}</p>
      ) : (
        groupedSkills.map((group) => (
          <section key={group.id} className="dsm-group">
            <div className="dsm-group-head">
              <span className="dsm-group-title">
                {t(`skills.group.${group.id}`)}
                <span className="dsm-badge dsm-badge-neutral">{group.items.length}</span>
              </span>
            </div>
            <div className="dsm-list">
              {group.items.map((skill) => {
                const isExpanded = expandedKey === skill.key;
                const detail = detailMap[skill.key];
                const isBusy = busyKey === skill.key;
                const confirming = confirmUninstallKey === skill.key;

                return (
                  <div key={skill.key} className={`dsm-item ${skill.enabled ? '' : 'is-disabled'}`.trim()}>
                    <div className="dsm-item-main">
                      <div className="dsm-item-info">
                        <div className="dsm-item-head">
                          <button
                            type="button"
                            className="dsm-btn dsm-btn-xs dsm-btn-ghost"
                            aria-expanded={isExpanded}
                            aria-label={t('skills.inspect')}
                            onClick={() => void handleToggleDetail(skill)}
                          >
                            {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                          </button>
                          <span className="dsm-item-name">{skill.name}</span>
                          <span className="dsm-badge dsm-badge-neutral">{t(`skills.source.${skill.source}`)}</span>
                          {skill.isSymlink ? (
                            <span className="dsm-badge dsm-badge-neutral" title={skill.symlinkTarget}>
                              <Link2 size={10} />
                              {t('skills.badge.symlink')}
                            </span>
                          ) : null}
                          {!skill.invocation.modelInvocable ? (
                            <span className="dsm-badge dsm-badge-amber">{t('skills.badge.manualOnly')}</span>
                          ) : null}
                          {skill.shadowed ? (
                            <span className="dsm-badge dsm-badge-amber">
                              {t('skills.badge.shadowed', { by: skill.shadowedBy ?? '' })}
                            </span>
                          ) : null}
                          {selectedWorkspace && skill.workspaceOverride === 'enabled' ? (
                            <span className="dsm-badge dsm-badge-green">{t('skills.override.enabled')}</span>
                          ) : null}
                          {selectedWorkspace && skill.workspaceOverride === 'disabled' ? (
                            <span className="dsm-badge dsm-badge-red">{t('skills.override.disabled')}</span>
                          ) : null}
                        </div>
                        <div className="dsm-item-desc">{skill.description}</div>
                      </div>

                      <div className="dsm-item-controls">
                        {selectedWorkspace && skill.workspaceOverride !== 'inherit' ? (
                          <button
                            type="button"
                            className="dsm-btn dsm-btn-xs dsm-btn-ghost"
                            title={t('skills.override.resetOne')}
                            aria-label={t('skills.override.resetOne')}
                            disabled={isBusy}
                            onClick={() => void handleSetOverride(skill, 'inherit')}
                          >
                            <RotateCcw size={12} />
                          </button>
                        ) : null}

                        {confirming ? (
                          <span className="dsm-confirm-bar">
                            <button
                              type="button"
                              className="dsm-btn dsm-btn-xs dsm-btn-danger-solid"
                              disabled={isBusy}
                              onClick={() => void handleUninstall(skill)}
                            >
                              {isBusy ? <Loader2 size={12} className="dsm-spin" /> : null}
                              {skill.isSymlink ? t('skills.uninstall.confirmSymlink') : t('skills.uninstall.confirm')}
                            </button>
                            <button
                              type="button"
                              className="dsm-btn dsm-btn-xs"
                              disabled={isBusy}
                              onClick={() => setConfirmUninstallKey(null)}
                            >
                              {t('common.cancel')}
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="dsm-btn dsm-btn-xs dsm-btn-ghost"
                            title={skill.removable ? t('skills.uninstall.action') : t('skills.uninstall.readonlyHint')}
                            aria-label={t('skills.uninstall.action')}
                            disabled={!skill.removable || isBusy}
                            onClick={() => setConfirmUninstallKey(skill.key)}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}

                        <button
                          type="button"
                          role="switch"
                          aria-checked={skill.enabled}
                          aria-label={skill.name}
                          className="dsm-toggle"
                          disabled={isBusy}
                          onClick={() => void handleToggleSkill(skill, !skill.enabled)}
                        >
                          <span className="dsm-toggle-knob" />
                        </button>
                      </div>
                    </div>

                    {isExpanded ? (
                      <div className="dsm-detail">
                        {selectedWorkspace ? (
                          <div className="dsm-header">
                            <span className="dsm-detail-k">{t('skills.override.label')}</span>
                            <div className="dsm-seg" role="group">
                              {(['inherit', 'enabled', 'disabled'] as WorkspaceOverrideState[]).map((mode) => (
                                <button
                                  key={mode}
                                  type="button"
                                  className={`dsm-seg-btn ${skill.workspaceOverride === mode ? 'is-active' : ''}`.trim()}
                                  disabled={isBusy}
                                  onClick={() => void handleSetOverride(skill, mode)}
                                >
                                  {t(`skills.override.mode.${mode}`)}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        <div className="dsm-detail-grid">
                          <div className="dsm-detail-field">
                            <span className="dsm-detail-k">{t('skills.detail.provider')}</span>
                            <span className="dsm-detail-v is-mono">{skill.provider}</span>
                          </div>
                          <div className="dsm-detail-field">
                            <span className="dsm-detail-k">{t('skills.detail.globalState')}</span>
                            <span className="dsm-detail-v">
                              {skill.globalEnabled ? t('common.enabled') : t('common.disabled')}
                            </span>
                          </div>
                          {skill.entryPath ? (
                            <div className="dsm-detail-field is-wide">
                              <span className="dsm-detail-k">{t('skills.detail.location')}</span>
                              <span className="dsm-detail-v is-mono">{skill.entryPath}</span>
                            </div>
                          ) : null}
                          {skill.symlinkTarget ? (
                            <div className="dsm-detail-field is-wide">
                              <span className="dsm-detail-k">{t('skills.detail.symlinkTarget')}</span>
                              <span className="dsm-detail-v is-mono">{skill.symlinkTarget}</span>
                            </div>
                          ) : null}
                        </div>

                        {detailLoading === skill.key ? (
                          <div className="dsm-detail-k">{t('common.loading')}</div>
                        ) : detail ? (
                          <>
                            {detail.files.length > 0 ? (
                              <div className="dsm-detail-field">
                                <span className="dsm-detail-k">
                                  {t('skills.detail.files', { count: detail.files.length })}
                                </span>
                                <div className="dsm-chip-list">
                                  {detail.files.map((file) => (
                                    <span key={file} className="dsm-chip">
                                      {file}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ) : null}
                            <div className="dsm-detail-field">
                              <span className="dsm-detail-k">{t('skills.detail.instructions')}</span>
                              <pre className="dsm-code">{detail.content || t('skills.detail.emptyBody')}</pre>
                            </div>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}

      {/* Diagnostics section for malformed SKILL.md files */}
      {catalog && catalog.diagnostics.length > 0 ? (
        <div className="dsm-card">
          <div className="dsm-card-head">
            <h3 className="dsm-card-title">
              <AlertTriangle size={14} />
              {t('skills.diagnostics.title', { count: catalog.diagnostics.length })}
            </h3>
          </div>
          <div className="dsm-card-body">
            {catalog.diagnostics.map((diag, idx) => (
              <div key={`${diag.path}-${idx}`} className="dsm-banner dsm-banner-warn">
                <div>
                  <div className="dsm-detail-v is-mono">{diag.path}</div>
                  <div>{diag.message}</div>
                </div>
                <span className="dsm-badge dsm-badge-amber">{diag.code}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
