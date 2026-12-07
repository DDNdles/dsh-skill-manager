import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  IconChevronDownOutlineRegular,
  IconEllipsisOutlineRegular,
  IconFolderOpenOutlineRegular,
  IconGlobeOutlineRegular,
  IconInfoOutlineRegular,
  IconLinkOutlineRegular,
  IconLoadingOutlineRegular,
  IconPlusOutlineRegular,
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
import type {
  SkillCatalogResponse,
  SkillDetailPayload,
  SkillListItem,
  WorkspaceOverrideState,
} from '../core/types.js';
import { rpc } from './rpc.js';

type Translator = (key: string, params?: Record<string, unknown>) => string;
type SkillFilterTab = 'all' | 'workspace' | 'user' | 'builtin' | 'disabled';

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

  // Create skill modal
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createWhen, setCreateWhen] = useState('');
  const [createBody, setCreateBody] = useState('');
  const [createTarget, setCreateTarget] = useState<'user' | 'workspace'>('user');
  const [createModelInvocable, setCreateModelInvocable] = useState(true);
  const [createUserInvocable, setCreateUserInvocable] = useState(true);

  const pushToast = useCallback((text: string, tone: 'default' | 'success' = 'success') => {
    setToast({ seq: Date.now(), text, tone });
  }, []);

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
  }, [ctx, expandedKey, pushToast, selectedWorkspace, t, uninstallTarget]);

  const handleCreateSkill = useCallback(async () => {
    setBusyKey('__create__');
    setError('');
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
      pushToast(t('skills.create.done', { path: res.createdPath }));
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
    pushToast,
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

  const filterLabel = t(`skills.filter.${filterTab}`);
  const summary = catalog?.summary;

  return (
    <div className="dsm" data-testid="dsh-skill-manager-skills">
      {/* Row 1: Scope selector — mirrors General Settings Permission / Language row */}
      <div className="dsm-row">
        <div className="dsm-row-text">
          <div className="dsm-row-title">{t('skills.scope.label')}</div>
          <div className="dsm-row-desc">
            {activeWorkspace
              ? `${activeWorkspace.path}${
                  summary && summary.overrideCount > 0
                    ? ` · ${t('skills.scope.overrideBadge', { count: summary.overrideCount })}`
                    : ''
                }`
              : t('skills.scope.globalSub')}
          </div>
        </div>

        <div className="dsm-row-controls">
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
                <span className="dsm-selector-label">
                  {activeWorkspace ? activeWorkspace.title : t('skills.scope.global')}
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
              <span className="dsm-menu-item-col">
                <span>{t('skills.scope.global')}</span>
                <span className="dsm-menu-item-sub">{t('skills.scope.globalSub')}</span>
              </span>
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
        </div>
      </div>

      {/* Row 2: Compact search, filter selector pill, and primary actions */}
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

          <Button
            variant="outline"
            size="sm"
            icon={<IconPlusOutlineRegular size={14} />}
            onClick={() => {
              setCreateTarget(selectedWorkspace ? 'workspace' : 'user');
              setShowCreate(true);
            }}
          >
            {t('skills.create.open')}
          </Button>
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

      {/* Create Skill Modal */}
      <Modal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title={t('skills.create.title')}
        closeLabel={t('common.cancel')}
        footer={
          <>
            <Button variant="outline" onClick={() => setShowCreate(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!createName.trim() || !createDesc.trim() || busyKey === '__create__'}
              onClick={() => void handleCreateSkill()}
            >
              {t('skills.create.submit')}
            </Button>
          </>
        }
      >
        <div className="dsm-form">
          {selectedWorkspace ? (
            <div className="dsm-field">
              <label className="dsm-label">{t('skills.create.target')}</label>
              <SegmentedControl
                label={t('skills.create.target')}
                value={createTarget}
                onChange={(v) => setCreateTarget(v)}
                options={[
                  { value: 'workspace', label: t('skills.create.targetWorkspace') },
                  { value: 'user', label: t('skills.create.targetUser') },
                ]}
              />
            </div>
          ) : null}

          <div className="dsm-field">
            <label className="dsm-label">{t('skills.create.name')}</label>
            <Input
              value={createName}
              placeholder="my-review-skill"
              onChange={(e) => setCreateName(e.target.value)}
            />
          </div>

          <div className="dsm-field">
            <label className="dsm-label">{t('skills.create.description')}</label>
            <Input
              value={createDesc}
              placeholder={t('skills.create.descriptionPlaceholder')}
              onChange={(e) => setCreateDesc(e.target.value)}
            />
          </div>

          <div className="dsm-field">
            <label className="dsm-label">{t('skills.create.whenToUse')}</label>
            <Input
              value={createWhen}
              placeholder={t('skills.create.whenToUsePlaceholder')}
              onChange={(e) => setCreateWhen(e.target.value)}
            />
          </div>

          <div className="dsm-field">
            <label className="dsm-label">{t('skills.create.content')}</label>
            <textarea
              className="dsm-textarea"
              value={createBody}
              placeholder={t('skills.create.contentPlaceholder')}
              onChange={(e) => setCreateBody(e.target.value)}
            />
          </div>

          <div className="dsm-field-row">
            <span className="dsm-label">{t('skills.create.modelInvocable')}</span>
            <Switch
              checked={createModelInvocable}
              label={t('skills.create.modelInvocable')}
              onChange={setCreateModelInvocable}
            />
          </div>

          <div className="dsm-field-row">
            <span className="dsm-label">{t('skills.create.userInvocable')}</span>
            <Switch
              checked={createUserInvocable}
              label={t('skills.create.userInvocable')}
              onChange={setCreateUserInvocable}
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
