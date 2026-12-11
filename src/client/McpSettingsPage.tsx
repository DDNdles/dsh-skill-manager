import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  IconCheckCircleOutlineRegular,
  IconChevronDownOutlineRegular,
  IconEditOutlineRegular,
  IconEllipsisOutlineRegular,
  IconGaugeOutlineRegular,
  IconLoadingOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  IconSearchOutlineRegular,
  IconTrashOutlineRegular,
  IconWarningOutlineRegular,
  Input,
  Menu,
  MenuItemButton,
  Modal,
  SegmentedControl,
  StateDot,
  Switch,
  Tag,
  Toast,
  Tooltip,
  type StateDotState,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type {
  McpCatalogResponse,
  McpFailureKind,
  McpProbeSummary,
  McpServerItem,
  McpServerUpsertInput,
  McpTransport,
} from '../core/types.js';
import { rpc } from './rpc.js';

type Translator = (key: string, params?: Record<string, unknown>) => string;
type McpFilterTab = 'all' | 'connected' | 'attention' | 'disabled' | 'streamable-http' | 'stdio';

interface ToastNotice {
  seq: number;
  text: string;
  tone?: 'default' | 'success';
}

interface KvPair {
  key: string;
  value: string;
}

interface McpFormState {
  editing: boolean;
  name: string;
  transport: McpTransport;
  enabled: boolean;
  url: string;
  headers: KvPair[];
  command: string;
  argsText: string;
  env: KvPair[];
  cwd: string;
  startupTimeoutMs: number;
  toolCallTimeoutMs: string;
  reconnectEnabled: boolean;
}

function emptyForm(): McpFormState {
  return {
    editing: false,
    name: '',
    transport: 'streamable-http',
    enabled: true,
    url: '',
    headers: [],
    command: '',
    argsText: '',
    env: [],
    cwd: '',
    startupTimeoutMs: 30000,
    toolCallTimeoutMs: '',
    reconnectEnabled: true,
  };
}

function formFromServer(server: McpServerItem): McpFormState {
  return {
    editing: true,
    name: server.name,
    transport: server.transport,
    enabled: server.enabled,
    url: server.url,
    headers: Object.entries(server.headers).map(([key, value]) => ({ key, value })),
    command: server.command,
    argsText: server.args.join(' '),
    env: Object.entries(server.env).map(([key, value]) => ({ key, value })),
    cwd: server.cwd,
    startupTimeoutMs: server.startupTimeoutMs,
    toolCallTimeoutMs: server.toolCallTimeoutMs ? String(server.toolCallTimeoutMs) : '',
    reconnectEnabled: server.reconnectEnabled,
  };
}

function kvListToRecord(list: KvPair[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of list) {
    const key = row.key.trim();
    if (key) out[key] = row.value;
  }
  return out;
}

function splitCommandArgs(raw: string): string[] {
  const out: string[] = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    out.push(match[1] ?? match[2] ?? match[3] ?? '');
  }
  return out;
}

function buildPayloadFromForm(form: McpFormState): McpServerUpsertInput {
  const toolTimeout = Number(form.toolCallTimeoutMs);
  return {
    name: form.name.trim(),
    transport: form.transport,
    enabled: form.enabled,
    ...(form.transport === 'streamable-http'
      ? {
          url: form.url.trim(),
          headers: kvListToRecord(form.headers),
        }
      : {
          command: form.command.trim(),
          args: splitCommandArgs(form.argsText),
          env: kvListToRecord(form.env),
          cwd: form.cwd.trim(),
        }),
    startupTimeoutMs: Number.isFinite(form.startupTimeoutMs) ? form.startupTimeoutMs : 30000,
    ...(form.toolCallTimeoutMs.trim() && Number.isFinite(toolTimeout) && toolTimeout >= 1000
      ? { toolCallTimeoutMs: toolTimeout }
      : {}),
    reconnectEnabled: form.reconnectEnabled,
  };
}

function serverDotState(server: McpServerItem, probing: boolean): StateDotState {
  if (probing) return 'ongoing';
  switch (server.status.state) {
    case 'connected':
      return 'done';
    case 'connecting':
    case 'reconnecting':
      return 'ongoing';
    case 'failed':
    case 'waiting-credentials':
      return 'error';
    default:
      return 'idle';
  }
}

function failureHintKey(kind: McpFailureKind | undefined): string {
  switch (kind) {
    case 'timeout':
      return 'mcp.failureHint.timeout';
    case 'connection-refused':
      return 'mcp.failureHint.connectionRefused';
    case 'auth':
      return 'mcp.failureHint.auth';
    case 'command-not-found':
      return 'mcp.failureHint.commandNotFound';
    case 'not-found':
      return 'mcp.failureHint.notFound';
    case 'protocol':
      return 'mcp.failureHint.protocol';
    case 'cleanup':
      return 'mcp.failureHint.cleanup';
    default:
      return 'mcp.failureHint.unknown';
  }
}

function ProbeSummaryBlock({ probe, t }: { probe: McpProbeSummary; t: Translator }) {
  return (
    <div className="dsm-drawer">
      <div className="dsm-drawer-row">
        <span className={probe.ok ? 'dsm-row-ok' : 'dsm-row-error'}>
          {probe.ok ? (
            <IconCheckCircleOutlineRegular size={13} />
          ) : (
            <IconWarningOutlineRegular size={13} />
          )}{' '}
          {probe.ok
            ? t('mcp.probe.okSummary', { ms: probe.durationMs, count: probe.toolNames.length })
            : t('mcp.probe.failSummary', {
                stage: t(`mcp.probe.stage.${probe.stage ?? 'connect'}`),
                ms: probe.durationMs,
              })}
        </span>
        {probe.serverInfo?.name ? (
          <span className="dsm-row-meta">
            {probe.serverInfo.name}
            {probe.serverInfo.version ? ` v${probe.serverInfo.version}` : ''}
          </span>
        ) : null}
      </div>

      {!probe.ok && probe.message ? <div className="dsm-mono">{probe.message}</div> : null}
      {!probe.ok ? <div className="dsm-row-meta">{t(failureHintKey(probe.failureKind))}</div> : null}
      {probe.cleanupError ? (
        <div className="dsm-row-meta">{t('mcp.probe.cleanupWarn', { error: probe.cleanupError })}</div>
      ) : null}

      {probe.ok && probe.toolNames.length > 0 ? (
        <div className="dsm-chips">
          {probe.toolNames.map((toolName) => (
            <span key={toolName} className="dsm-chip">
              {toolName}
            </span>
          ))}
          {probe.truncated ? <span className="dsm-chip">…</span> : null}
        </div>
      ) : null}
    </div>
  );
}

function McpServerRow({
  server,
  expanded,
  busy,
  probing,
  t,
  onToggleExpand,
  onProbe,
  onToggleEnabled,
  onEdit,
  onRestart,
  onRequestUninstall,
}: {
  server: McpServerItem;
  expanded: boolean;
  busy: boolean;
  probing: boolean;
  t: Translator;
  onToggleExpand: () => void;
  onProbe: () => void;
  onToggleEnabled: (next: boolean) => void;
  onEdit: () => void;
  onRestart: () => void;
  onRequestUninstall: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const dotState = serverDotState(server, probing);
  const statusLabel = t(`mcp.status.${server.status.state}`);
  const transportLabel = server.transport === 'streamable-http' ? 'HTTP' : 'Stdio';
  const toolCount = Math.max(server.liveTools.length, server.status.toolCount ?? 0);
  const hasMenu = server.editable || server.origin === 'managed' || server.removable;

  return (
    <div className={`dsm-item ${server.enabled ? '' : 'is-muted'}`.trim()}>
      <div className="dsm-row">
        <button
          type="button"
          className="dsm-row-trigger"
          aria-expanded={expanded}
          onClick={onToggleExpand}
        >
          <span className="dsm-row-title-line">
            {server.name.toLowerCase() === 'magpie' ? null : <StateDot state={dotState} />}
            <span className="dsm-row-title">{server.name}</span>
            <Tag tone="outline">{transportLabel}</Tag>
            {server.origin === 'plugin' ? <Tag tone="outline">{t('mcp.origin.plugin')}</Tag> : null}
            <span className="dsm-row-meta">
              {statusLabel}
              {toolCount > 0 ? ` · ${t('mcp.toolCount', { count: toolCount })}` : ''}
              {server.lastProbe
                ? server.lastProbe.ok
                  ? ` · ${server.lastProbe.durationMs}ms`
                  : ` · ${t('mcp.status.failed')}`
                : ''}
            </span>
          </span>

          <span className="dsm-row-desc dsm-mono">{server.endpoint}</span>

          {server.status.lastError ? <span className="dsm-row-error">{server.status.lastError}</span> : null}
          {!server.status.lastError && server.lastProbe && !server.lastProbe.ok ? (
            <span className="dsm-row-error">
              {server.lastProbe.message || t(failureHintKey(server.lastProbe.failureKind))}
            </span>
          ) : null}
        </button>

        <div className="dsm-row-controls">
          <Tooltip label={t('mcp.probe.test')} side="bottom" portal>
            <button
              type="button"
              className="dsm-action-pill is-compact"
              disabled={probing || busy}
              aria-label={t('mcp.probe.test')}
              onClick={onProbe}
            >
              {probing ? (
                <IconLoadingOutlineRegular size={13} className="dsm-spin" />
              ) : (
                <IconGaugeOutlineRegular size={13} />
              )}
              <span>{t('mcp.probe.testShort')}</span>
            </button>
          </Tooltip>

          <Switch
            checked={server.enabled}
            disabled={busy || !server.toggleable}
            label={server.name}
            onChange={onToggleEnabled}
          />

          {hasMenu ? (
            <Menu
              open={menuOpen}
              onClose={() => setMenuOpen(false)}
              portal
              align="end"
              anchor={
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={server.name}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  icon={<IconEllipsisOutlineRegular size={15} />}
                  onClick={() => setMenuOpen((v) => !v)}
                />
              }
            >
              {server.editable ? (
                <MenuItemButton
                  icon={<IconEditOutlineRegular size={14} />}
                  onSelect={() => {
                    setMenuOpen(false);
                    onEdit();
                  }}
                >
                  {t('common.edit')}
                </MenuItemButton>
              ) : null}

              {server.origin === 'managed' && server.enabled ? (
                <MenuItemButton
                  icon={<IconRefreshOutlineRegular size={14} />}
                  onSelect={() => {
                    setMenuOpen(false);
                    onRestart();
                  }}
                >
                  {t('mcp.restart')}
                </MenuItemButton>
              ) : null}

              {server.removable ? (
                <MenuItemButton
                  danger
                  icon={<IconTrashOutlineRegular size={14} />}
                  onSelect={() => {
                    setMenuOpen(false);
                    onRequestUninstall();
                  }}
                >
                  {t('mcp.uninstall.action')}
                </MenuItemButton>
              ) : null}
            </Menu>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <>
          {server.lastProbe ? <ProbeSummaryBlock probe={server.lastProbe} t={t} /> : null}
          <div className="dsm-drawer">
            <div className="dsm-drawer-row">
              <span>{t('mcp.detail.namespace')}</span>
              <span className="dsm-mono">{`mcp__${server.name}__*`}</span>
            </div>
            <div className="dsm-drawer-row">
              <span>{t('mcp.form.url')}</span>
              <span className="dsm-mono">{server.endpoint}</span>
            </div>
            {server.cwd ? (
              <div className="dsm-drawer-row">
                <span>{t('mcp.form.cwd')}</span>
                <span className="dsm-mono">{server.cwd}</span>
              </div>
            ) : null}
            {Object.keys(server.headers).length > 0 ? (
              <div className="dsm-drawer-row">
                <span>{t('mcp.form.headers')}</span>
                <span className="dsm-mono">
                  {Object.entries(server.headers)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(' · ')}
                </span>
              </div>
            ) : null}
            {Object.keys(server.env).length > 0 ? (
              <div className="dsm-drawer-row">
                <span>{t('mcp.form.env')}</span>
                <span className="dsm-mono">
                  {Object.entries(server.env)
                    .map(([k, v]) => `${k}=${v}`)
                    .join(' · ')}
                </span>
              </div>
            ) : null}
            {server.liveTools.length > 0 ? (
              <div className="dsm-chips">
                {server.liveTools.map((tool) => (
                  <span key={tool} className="dsm-chip">
                    {tool}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

export function McpSettingsPage({ ctx, t }: { ctx: any; t: Translator }) {
  const [catalog, setCatalog] = useState<McpCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [probingIds, setProbingIds] = useState<Record<string, boolean>>({});
  const [probingAll, setProbingAll] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const [query, setQuery] = useState('');
  const [filterTab, setFilterTab] = useState<McpFilterTab>('all');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [uninstallTarget, setUninstallTarget] = useState<McpServerItem | null>(null);

  // Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<McpFormState>(emptyForm);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [draftProbe, setDraftProbe] = useState<McpProbeSummary | null>(null);
  const [draftProbing, setDraftProbing] = useState(false);

  const pushToast = useCallback((text: string, tone: 'default' | 'success' = 'success') => {
    setToast({ seq: Date.now(), text, tone });
  }, []);

  const loadCatalog = useCallback(
    async (signal?: AbortSignal, options?: { refresh?: boolean; silent?: boolean }) => {
      try {
        const res = await rpc<McpCatalogResponse>(
          ctx,
          'listMcp',
          options?.refresh ? { refresh: true } : {},
          signal,
        );
        if (signal?.aborted) return;
        setCatalog(res);
        if (!options?.silent) setError('');
      } catch (cause) {
        if (signal?.aborted) return;
        if (!options?.silent) {
          setError(cause instanceof Error ? cause.message : t('errors.loadMcp'));
        }
      } finally {
        if (!signal?.aborted && !options?.silent) setLoading(false);
      }
    },
    [ctx, t],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadCatalog(controller.signal);
    return () => controller.abort();
  }, [loadCatalog]);

  const hasRetryableServer = useMemo(
    () =>
      Boolean(
        catalog?.servers.some(
          (s) =>
            s.enabled &&
            (s.status.state === 'connecting' ||
              s.status.state === 'reconnecting' ||
              s.status.state === 'failed'),
        ),
      ),
    [catalog?.servers],
  );

  useEffect(() => {
    if (!hasRetryableServer || busyId) return;
    let cancelled = false;
    let delayMs = 500;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let activeController: AbortController | undefined;

    const scheduleNext = () => {
      if (cancelled) return;
      timer = setTimeout(() => {
        if (cancelled) return;
        activeController = new AbortController();
        void loadCatalog(activeController.signal, { refresh: true, silent: true }).finally(() => {
          delayMs = Math.min(10_000, Math.round(delayMs * 1.5));
          scheduleNext();
        });
      }, delayMs);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      activeController?.abort();
    };
  }, [busyId, hasRetryableServer, loadCatalog]);

  const handleToggle = useCallback(
    async (server: McpServerItem, enabled: boolean) => {
      setBusyId(server.id);
      setError('');
      try {
        const next = await rpc<McpCatalogResponse>(ctx, 'toggleMcp', { id: server.id, enabled });
        setCatalog(next);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('errors.save'));
      } finally {
        setBusyId(null);
      }
    },
    [ctx, t],
  );

  const handleUninstall = useCallback(async () => {
    if (!uninstallTarget) return;
    const server = uninstallTarget;
    setBusyId(server.id);
    setError('');
    try {
      const next = await rpc<McpCatalogResponse>(ctx, 'uninstallMcp', { id: server.id });
      setCatalog(next);
      setUninstallTarget(null);
      if (expandedId === server.id) setExpandedId(null);
      pushToast(t('mcp.uninstall.done', { name: server.name }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.uninstall'));
    } finally {
      setBusyId(null);
    }
  }, [ctx, expandedId, pushToast, t, uninstallTarget]);

  const handleRestart = useCallback(
    async (server: McpServerItem) => {
      setBusyId(server.id);
      setError('');
      try {
        const next = await rpc<McpCatalogResponse>(ctx, 'restartMcp', { id: server.id });
        setCatalog(next);
        pushToast(t('mcp.restarted', { name: server.name }));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('errors.save'));
      } finally {
        setBusyId(null);
      }
    },
    [ctx, pushToast, t],
  );

  const handleProbeOne = useCallback(
    async (server: McpServerItem) => {
      setProbingIds((prev) => ({ ...prev, [server.id]: true }));
      setError('');
      try {
        const res = await rpc<{ id: string; probe: McpProbeSummary; catalog?: McpCatalogResponse }>(ctx, 'probeMcp', {
          id: server.id,
          timeoutMs: 10000,
        });
        if (res.catalog) {
          setCatalog(res.catalog);
        } else {
          setCatalog((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              servers: prev.servers.map((item) => {
                if (item.id !== server.id) return item;
                const nextStatus =
                  item.enabled && item.status.state === 'connecting'
                    ? res.probe.ok
                      ? {
                          state: 'connected' as const,
                          toolCount: res.probe.toolNames.length,
                          connectedAt: res.probe.probedAt,
                        }
                      : {
                          state: 'failed' as const,
                          ...(res.probe.message ? { lastError: res.probe.message } : {}),
                          failureKind: res.probe.failureKind,
                        }
                    : item.status;
                return { ...item, status: nextStatus, lastProbe: res.probe };
              }),
            };
          });
        }
        setExpandedId(server.id);
        if (res.probe.ok) {
          pushToast(
            t('mcp.probe.okSummary', {
              ms: res.probe.durationMs,
              count: res.probe.toolNames.length,
            }),
          );
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('errors.probe'));
      } finally {
        setProbingIds((prev) => {
          const next = { ...prev };
          delete next[server.id];
          return next;
        });
      }
    },
    [ctx, pushToast, t],
  );

  const handleProbeAll = useCallback(async () => {
    setProbingAll(true);
    setError('');
    try {
      const res = await rpc<{ results: Record<string, McpProbeSummary>; catalog: McpCatalogResponse }>(
        ctx,
        'probeAllMcp',
        { timeoutMs: 10000 },
      );
      setCatalog(res.catalog);
      const values = Object.values(res.results);
      const okCount = values.filter((r) => r.ok).length;
      pushToast(t('mcp.probe.allDone', { ok: okCount, total: values.length }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.probe'));
    } finally {
      setProbingAll(false);
    }
  }, [ctx, pushToast, t]);

  const handleProbeDraft = useCallback(async () => {
    setDraftProbing(true);
    setDraftProbe(null);
    setError('');
    try {
      const payload = buildPayloadFromForm(form);
      const probe = await rpc<McpProbeSummary>(ctx, 'probeMcpDraft', {
        ...(payload as unknown as Record<string, unknown>),
        timeoutMs: 10000,
      });
      setDraftProbe(probe);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.probe'));
    } finally {
      setDraftProbing(false);
    }
  }, [ctx, form, t]);

  const handleSaveForm = useCallback(async () => {
    setBusyId('__save_form__');
    setError('');
    try {
      const payload = buildPayloadFromForm(form);
      const next = await rpc<McpCatalogResponse>(ctx, 'upsertMcp', payload as unknown as Record<string, unknown>);
      setCatalog(next);
      setFormOpen(false);
      setDraftProbe(null);
      pushToast(t('mcp.form.saved', { name: payload.name }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.save'));
    } finally {
      setBusyId(null);
    }
  }, [ctx, form, pushToast, t]);

  const filteredServers = useMemo(() => {
    const list = catalog?.servers ?? [];
    const needle = query.trim().toLowerCase();
    return list.filter((s) => {
      if (filterTab === 'connected' && s.status.state !== 'connected') return false;
      if (
        filterTab === 'attention' &&
        s.status.state !== 'failed' &&
        s.status.state !== 'reconnecting' &&
        s.status.state !== 'waiting-credentials'
      ) {
        return false;
      }
      if (filterTab === 'disabled' && s.enabled && s.status.state !== 'disabled') return false;
      if (filterTab === 'streamable-http' && s.transport !== 'streamable-http') return false;
      if (filterTab === 'stdio' && s.transport !== 'stdio') return false;
      if (!needle) return true;
      return (
        s.name.toLowerCase().includes(needle) ||
        s.endpoint.toLowerCase().includes(needle) ||
        s.liveTools.some((tool) => tool.toLowerCase().includes(needle))
      );
    });
  }, [catalog?.servers, filterTab, query]);

  const filterLabel = t(`mcp.filter.${filterTab}`);

  return (
    <div className="dsm" data-testid="dsh-skill-manager-mcp">
      {/* Row 1: Minimal connectivity check row */}
      <div className="dsm-row">
        <div className="dsm-row-text">
          <div className="dsm-row-title">{t('mcp.probe.rowTitle')}</div>
        </div>
        <div className="dsm-row-controls">
          <button
            type="button"
            className="dsm-action-pill"
            disabled={probingAll || loading || (catalog?.servers.length ?? 0) === 0}
            onClick={() => void handleProbeAll()}
          >
            {probingAll ? (
              <IconLoadingOutlineRegular size={15} className="dsm-spin" />
            ) : (
              <IconGaugeOutlineRegular size={15} />
            )}
            <span>{probingAll ? t('common.loading') : t('mcp.probe.testAll')}</span>
          </button>
        </div>
      </div>

      {/* Row 2: Search, filter selector pill, and refresh */}
      <div className="dsm-toolbar">
        <div className="dsm-toolbar-left">
          <Input
            type="search"
            className="dsm-search"
            icon={<IconSearchOutlineRegular size={14} />}
            placeholder={t('mcp.searchPlaceholder')}
            aria-label={t('mcp.searchPlaceholder')}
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
              { id: 'all', label: t('mcp.filter.all') },
              { id: 'connected', label: t('mcp.filter.connected') },
              { id: 'attention', label: t('mcp.filter.attention') },
              { id: 'disabled', label: t('mcp.filter.disabled') },
              { id: 'streamable-http', label: 'HTTP' },
              { id: 'stdio', label: 'Stdio' },
            ]}
            onSelect={(id) => {
              setFilterMenuOpen(false);
              setFilterTab(id as McpFilterTab);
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
                void loadCatalog(undefined, { refresh: true });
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

      {/* Flat hairline-separated MCP server rows */}
      {loading && !catalog ? (
        <div className="dsm-empty">{t('common.loading')}</div>
      ) : filteredServers.length === 0 ? (
        <div className="dsm-empty">{t('mcp.empty')}</div>
      ) : (
        <div className="dsm-list">
          {filteredServers.map((server) => (
            <McpServerRow
              key={server.id}
              server={server}
              expanded={expandedId === server.id}
              busy={busyId === server.id}
              probing={Boolean(probingIds[server.id])}
              t={t}
              onToggleExpand={() => setExpandedId((prev) => (prev === server.id ? null : server.id))}
              onProbe={() => void handleProbeOne(server)}
              onToggleEnabled={(next) => void handleToggle(server, next)}
              onEdit={() => {
                setForm(formFromServer(server));
                setDraftProbe(null);
                setShowAdvanced(false);
                setFormOpen(true);
              }}
              onRestart={() => void handleRestart(server)}
              onRequestUninstall={() => setUninstallTarget(server)}
            />
          ))}
        </div>
      )}

      {/* Add / Edit MCP Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={form.editing ? t('mcp.form.editTitle', { name: form.name }) : t('mcp.form.addTitle')}
        closeLabel={t('common.cancel')}
        footer={
          <>
            <Button
              variant="ghost"
              disabled={draftProbing || !form.name.trim()}
              icon={
                draftProbing ? (
                  <IconLoadingOutlineRegular size={14} className="dsm-spin" />
                ) : (
                  <IconGaugeOutlineRegular size={14} />
                )
              }
              onClick={() => void handleProbeDraft()}
            >
              {draftProbing ? t('common.loading') : t('mcp.probe.testDraft')}
            </Button>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={
                busyId === '__save_form__' ||
                !form.name.trim() ||
                (form.transport === 'streamable-http' ? !form.url.trim() : !form.command.trim())
              }
              onClick={() => void handleSaveForm()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="dsm-form">
          <div className="dsm-field">
            <label className="dsm-label">{t('mcp.form.transport')}</label>
            <SegmentedControl
              label={t('mcp.form.transport')}
              value={form.transport}
              onChange={(v) => setForm((f) => ({ ...f, transport: v }))}
              options={[
                { value: 'streamable-http', label: 'Streamable HTTP' },
                { value: 'stdio', label: 'Stdio' },
              ]}
            />
          </div>

          <div className="dsm-field">
            <label className="dsm-label">{t('mcp.form.name')}</label>
            <Input
              value={form.name}
              disabled={form.editing}
              placeholder="github"
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>

          {form.transport === 'streamable-http' ? (
            <>
              <div className="dsm-field">
                <label className="dsm-label">{t('mcp.form.url')}</label>
                <Input
                  value={form.url}
                  placeholder="https://example.com/mcp"
                  onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
                />
              </div>

              <div className="dsm-field">
                <div className="dsm-drawer-row">
                  <label className="dsm-label">{t('mcp.form.headers')}</label>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<IconPlusOutlineRegular size={13} />}
                    onClick={() => setForm((f) => ({ ...f, headers: [...f.headers, { key: '', value: '' }] }))}
                  >
                    {t('mcp.form.addRow')}
                  </Button>
                </div>
                {form.headers.length > 0 ? (
                  <div className="dsm-kv-list">
                    {form.headers.map((pair, idx) => (
                      <div key={idx} className="dsm-kv-row">
                        <Input
                          value={pair.key}
                          placeholder="Authorization"
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              headers: f.headers.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)),
                            }))
                          }
                        />
                        <Input
                          value={pair.value}
                          placeholder="Bearer ${TOKEN}"
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              headers: f.headers.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)),
                            }))
                          }
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('common.cancel')}
                          icon={<IconTrashOutlineRegular size={13} />}
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              headers: f.headers.filter((_, i) => i !== idx),
                            }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <div className="dsm-field">
                <label className="dsm-label">{t('mcp.form.command')}</label>
                <Input
                  value={form.command}
                  placeholder="npx"
                  onChange={(e) => setForm((f) => ({ ...f, command: e.target.value }))}
                />
              </div>
              <div className="dsm-field">
                <label className="dsm-label">{t('mcp.form.args')}</label>
                <Input
                  value={form.argsText}
                  placeholder="-y @modelcontextprotocol/server-github"
                  onChange={(e) => setForm((f) => ({ ...f, argsText: e.target.value }))}
                />
              </div>
              <div className="dsm-field">
                <label className="dsm-label">{t('mcp.form.cwd')}</label>
                <Input
                  value={form.cwd}
                  placeholder={t('mcp.form.cwdPlaceholder')}
                  onChange={(e) => setForm((f) => ({ ...f, cwd: e.target.value }))}
                />
              </div>
              <div className="dsm-field">
                <div className="dsm-drawer-row">
                  <label className="dsm-label">{t('mcp.form.env')}</label>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<IconPlusOutlineRegular size={13} />}
                    onClick={() => setForm((f) => ({ ...f, env: [...f.env, { key: '', value: '' }] }))}
                  >
                    {t('mcp.form.addRow')}
                  </Button>
                </div>
                {form.env.length > 0 ? (
                  <div className="dsm-kv-list">
                    {form.env.map((pair, idx) => (
                      <div key={idx} className="dsm-kv-row">
                        <Input
                          value={pair.key}
                          placeholder="GITHUB_TOKEN"
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              env: f.env.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)),
                            }))
                          }
                        />
                        <Input
                          value={pair.value}
                          placeholder="ghp_..."
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              env: f.env.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)),
                            }))
                          }
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('common.cancel')}
                          icon={<IconTrashOutlineRegular size={13} />}
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              env: f.env.filter((_, i) => i !== idx),
                            }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </>
          )}

          <div className="dsm-field-row">
            <span className="dsm-label">{t('mcp.form.enableNow')}</span>
            <Switch
              checked={form.enabled}
              label={t('mcp.form.enableNow')}
              onChange={(checked) => setForm((f) => ({ ...f, enabled: checked }))}
            />
          </div>

          <div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowAdvanced((v) => !v)}
            >
              {t('mcp.form.advanced')}
            </Button>
          </div>

          {showAdvanced ? (
            <>
              <div className="dsm-grid-2">
                <div className="dsm-field">
                  <label className="dsm-label">{t('mcp.form.startupTimeout')}</label>
                  <Input
                    type="number"
                    min={1000}
                    value={String(form.startupTimeoutMs)}
                    onChange={(e) => setForm((f) => ({ ...f, startupTimeoutMs: Number(e.target.value) || 30000 }))}
                  />
                </div>
                <div className="dsm-field">
                  <label className="dsm-label">{t('mcp.form.toolTimeout')}</label>
                  <Input
                    type="number"
                    min={1000}
                    placeholder="30000"
                    value={form.toolCallTimeoutMs}
                    onChange={(e) => setForm((f) => ({ ...f, toolCallTimeoutMs: e.target.value }))}
                  />
                </div>
              </div>
              <div className="dsm-field-row">
                <span className="dsm-label">{t('mcp.form.reconnect')}</span>
                <Switch
                  checked={form.reconnectEnabled}
                  label={t('mcp.form.reconnect')}
                  onChange={(checked) => setForm((f) => ({ ...f, reconnectEnabled: checked }))}
                />
              </div>
            </>
          ) : null}

          {draftProbe ? <ProbeSummaryBlock probe={draftProbe} t={t} /> : null}
        </div>
      </Modal>

      {/* Confirm Uninstall Modal */}
      <Modal
        open={uninstallTarget !== null}
        onClose={() => setUninstallTarget(null)}
        tone="warning"
        title={t('mcp.uninstall.action')}
        description={uninstallTarget ? `${uninstallTarget.name} (${uninstallTarget.endpoint})` : undefined}
        closeLabel={t('common.cancel')}
        footer={
          <>
            <Button variant="outline" onClick={() => setUninstallTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={busyId === uninstallTarget?.id}
              onClick={() => void handleUninstall()}
            >
              {t('mcp.uninstall.confirm')}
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
