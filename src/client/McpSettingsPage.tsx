import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileJson,
  Loader2,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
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

function statusDotClass(state: McpServerItem['status']['state']): string {
  switch (state) {
    case 'connected':
      return 'dsm-dot-green';
    case 'connecting':
      return 'dsm-dot-blue';
    case 'reconnecting':
    case 'waiting-credentials':
      return 'dsm-dot-amber';
    case 'failed':
      return 'dsm-dot-red';
    default:
      return 'dsm-dot-gray';
  }
}

function statusBadgeClass(state: McpServerItem['status']['state']): string {
  switch (state) {
    case 'connected':
      return 'dsm-badge-green';
    case 'connecting':
      return 'dsm-badge-blue';
    case 'reconnecting':
    case 'waiting-credentials':
      return 'dsm-badge-amber';
    case 'failed':
      return 'dsm-badge-red';
    default:
      return 'dsm-badge-neutral';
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

function ProbeResultBanner({ probe, t }: { probe: McpProbeSummary; t: Translator }) {
  const [showTools, setShowTools] = useState(false);

  return (
    <div className={`dsm-probe-box ${probe.ok ? 'is-ok' : 'is-fail'}`}>
      <div className="dsm-probe-head">
        <span className="dsm-probe-title">
          {probe.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
          {probe.ok
            ? t('mcp.probe.okSummary', { ms: probe.durationMs, count: probe.toolNames.length })
            : t('mcp.probe.failSummary', {
                stage: t(`mcp.probe.stage.${probe.stage ?? 'connect'}`),
                ms: probe.durationMs,
              })}
        </span>
        <div className="dsm-actions">
          {probe.serverInfo?.name ? (
            <span className="dsm-badge dsm-badge-neutral">
              {probe.serverInfo.name}
              {probe.serverInfo.version ? ` v${probe.serverInfo.version}` : ''}
            </span>
          ) : null}
          {probe.ok && probe.toolNames.length > 0 ? (
            <button
              type="button"
              className="dsm-btn dsm-btn-xs dsm-btn-ghost"
              onClick={() => setShowTools((v) => !v)}
            >
              {showTools ? t('mcp.probe.hideTools') : t('mcp.probe.showTools', { count: probe.toolNames.length })}
            </button>
          ) : null}
        </div>
      </div>

      {!probe.ok && probe.message ? <div className="dsm-probe-msg">{probe.message}</div> : null}
      {!probe.ok ? <div className="dsm-probe-hint">{t(failureHintKey(probe.failureKind))}</div> : null}
      {probe.cleanupError ? (
        <div className="dsm-probe-hint">{t('mcp.probe.cleanupWarn', { error: probe.cleanupError })}</div>
      ) : null}

      {probe.ok && showTools && probe.toolNames.length > 0 ? (
        <div className="dsm-chip-list">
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

export function McpSettingsPage({ ctx, t }: { ctx: any; t: Translator }) {
  const [catalog, setCatalog] = useState<McpCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [probingIds, setProbingIds] = useState<Record<string, boolean>>({});
  const [probingAll, setProbingAll] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [query, setQuery] = useState('');
  const [filterTab, setFilterTab] = useState<McpFilterTab>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmUninstallId, setConfirmUninstallId] = useState<string | null>(null);

  // Add/Edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<McpFormState>(emptyForm);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [draftProbe, setDraftProbe] = useState<McpProbeSummary | null>(null);
  const [draftProbing, setDraftProbing] = useState(false);

  // JSON Import state
  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState('');

  const loadCatalog = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await rpc<McpCatalogResponse>(ctx, 'listMcp', {}, signal);
        if (signal?.aborted) return;
        setCatalog(res);
        setError('');
      } catch (cause) {
        if (signal?.aborted) return;
        setError(cause instanceof Error ? cause.message : t('errors.loadMcp'));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [ctx, t],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadCatalog(controller.signal);
    return () => controller.abort();
  }, [loadCatalog]);

  const handleToggle = useCallback(
    async (server: McpServerItem, enabled: boolean) => {
      setBusyId(server.id);
      setError('');
      setNotice('');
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

  const handleUninstall = useCallback(
    async (server: McpServerItem) => {
      setBusyId(server.id);
      setError('');
      setNotice('');
      try {
        const next = await rpc<McpCatalogResponse>(ctx, 'uninstallMcp', { id: server.id });
        setCatalog(next);
        setConfirmUninstallId(null);
        setNotice(t('mcp.uninstall.done', { name: server.name }));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('errors.uninstall'));
      } finally {
        setBusyId(null);
      }
    },
    [ctx, t],
  );

  const handleRestart = useCallback(
    async (server: McpServerItem) => {
      setBusyId(server.id);
      setError('');
      setNotice('');
      try {
        const next = await rpc<McpCatalogResponse>(ctx, 'restartMcp', { id: server.id });
        setCatalog(next);
        setNotice(t('mcp.restarted', { name: server.name }));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('errors.save'));
      } finally {
        setBusyId(null);
      }
    },
    [ctx, t],
  );

  const handleProbeOne = useCallback(
    async (server: McpServerItem) => {
      setProbingIds((prev) => ({ ...prev, [server.id]: true }));
      setError('');
      try {
        const res = await rpc<{ id: string; probe: McpProbeSummary }>(ctx, 'probeMcp', {
          id: server.id,
          timeoutMs: 10000,
        });
        setCatalog((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            servers: prev.servers.map((item) =>
              item.id === server.id ? { ...item, lastProbe: res.probe } : item,
            ),
          };
        });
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
    [ctx, t],
  );

  const handleProbeAll = useCallback(async () => {
    setProbingAll(true);
    setError('');
    setNotice('');
    try {
      const res = await rpc<{ results: Record<string, McpProbeSummary>; catalog: McpCatalogResponse }>(
        ctx,
        'probeAllMcp',
        { timeoutMs: 10000 },
      );
      setCatalog(res.catalog);
      const values = Object.values(res.results);
      const okCount = values.filter((r) => r.ok).length;
      setNotice(t('mcp.probe.allDone', { ok: okCount, total: values.length }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.probe'));
    } finally {
      setProbingAll(false);
    }
  }, [ctx, t]);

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
    setNotice('');
    try {
      const payload = buildPayloadFromForm(form);
      const next = await rpc<McpCatalogResponse>(ctx, 'upsertMcp', payload as unknown as Record<string, unknown>);
      setCatalog(next);
      setFormOpen(false);
      setDraftProbe(null);
      setNotice(t('mcp.form.saved', { name: payload.name }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.save'));
    } finally {
      setBusyId(null);
    }
  }, [ctx, form, t]);

  const handleImportJson = useCallback(async () => {
    if (!importJson.trim()) return;
    setBusyId('__import__');
    setError('');
    setNotice('');
    try {
      const res = await rpc<{
        imported: string[];
        errors: Array<{ name: string; message: string }>;
        catalog: McpCatalogResponse;
      }>(ctx, 'importMcpJson', { json: importJson });
      setCatalog(res.catalog);
      if (res.errors.length > 0) {
        setError(res.errors.map((e) => `${e.name}: ${e.message}`).join(' · '));
      }
      if (res.imported.length > 0) {
        setNotice(t('mcp.import.done', { count: res.imported.length }));
        setImportJson('');
        setImportOpen(false);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('errors.save'));
    } finally {
      setBusyId(null);
    }
  }, [ctx, importJson, t]);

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

  const summary = catalog?.summary;

  return (
    <div className="dsm dsm-page" data-testid="dsh-skill-manager-mcp">
      <div className="dsm-header">
        <div className="dsm-header-text">
          <h2 className="dsm-title">{t('mcp.title')}</h2>
          <p className="dsm-subtitle">{t('mcp.subtitle')}</p>
        </div>
        <div className="dsm-actions">
          <button
            type="button"
            className="dsm-btn dsm-btn-sm"
            disabled={probingAll || (catalog?.servers.length ?? 0) === 0}
            onClick={() => void handleProbeAll()}
          >
            {probingAll ? <Loader2 size={14} className="dsm-spin" /> : <Activity size={14} />}
            {t('mcp.probe.testAll')}
          </button>
          {catalog?.capabilities.canMutateManaged ? (
            <>
              <button
                type="button"
                className="dsm-btn dsm-btn-sm"
                onClick={() => {
                  setImportOpen((v) => !v);
                  setFormOpen(false);
                }}
              >
                <FileJson size={14} />
                {t('mcp.import.open')}
              </button>
              <button
                type="button"
                className="dsm-btn dsm-btn-sm dsm-btn-primary"
                onClick={() => {
                  setForm(emptyForm());
                  setDraftProbe(null);
                  setShowAdvanced(false);
                  setImportOpen(false);
                  setFormOpen(true);
                }}
              >
                <Plus size={14} />
                {t('mcp.form.addOpen')}
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="dsm-btn dsm-btn-sm dsm-btn-icon"
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
            disabled={loading}
            onClick={() => void loadCatalog()}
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

      {/* Summary metrics */}
      <div className="dsm-stats">
        <div className="dsm-stat">
          <span className="dsm-stat-val">{summary?.total ?? 0}</span>
          <span className="dsm-stat-label">{t('mcp.stats.total')}</span>
        </div>
        <div className="dsm-stat">
          <span className="dsm-stat-val is-ok">{summary?.connected ?? 0}</span>
          <span className="dsm-stat-label">{t('mcp.stats.connected')}</span>
        </div>
        <div className="dsm-stat">
          <span className="dsm-stat-val is-accent">{summary?.totalTools ?? 0}</span>
          <span className="dsm-stat-label">{t('mcp.stats.tools')}</span>
        </div>
        <div className="dsm-stat">
          <span className={`dsm-stat-val ${(summary?.attention ?? 0) > 0 ? 'is-danger' : ''}`.trim()}>
            {summary?.attention ?? 0}
          </span>
          <span className="dsm-stat-label">{t('mcp.stats.attention')}</span>
        </div>
      </div>

      {/* Import JSON drawer */}
      {importOpen ? (
        <div className="dsm-card">
          <div className="dsm-card-head">
            <h3 className="dsm-card-title">
              <FileJson size={15} />
              {t('mcp.import.title')}
            </h3>
            <button type="button" className="dsm-btn dsm-btn-xs dsm-btn-ghost" onClick={() => setImportOpen(false)}>
              <X size={14} />
            </button>
          </div>
          <div className="dsm-card-body">
            <textarea
              className="dsm-textarea is-mono"
              value={importJson}
              placeholder={'{\n  "mcpServers": {\n    "my-server": {\n      "url": "http://127.0.0.1:8080/mcp"\n    }\n  }\n}'}
              onChange={(e) => setImportJson(e.target.value)}
            />
            <div className="dsm-form-foot">
              <span className="dsm-detail-k">{t('mcp.import.hint')}</span>
              <div className="dsm-actions">
                <button type="button" className="dsm-btn dsm-btn-sm" onClick={() => setImportOpen(false)}>
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="dsm-btn dsm-btn-sm dsm-btn-primary"
                  disabled={!importJson.trim() || busyId === '__import__'}
                  onClick={() => void handleImportJson()}
                >
                  {busyId === '__import__' ? <Loader2 size={13} className="dsm-spin" /> : null}
                  {t('mcp.import.submit')}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Add / Edit MCP Server Form */}
      {formOpen ? (
        <div className="dsm-card">
          <div className="dsm-card-head">
            <h3 className="dsm-card-title">
              <Plug size={15} />
              {form.editing ? t('mcp.form.editTitle', { name: form.name }) : t('mcp.form.addTitle')}
            </h3>
            <button type="button" className="dsm-btn dsm-btn-xs dsm-btn-ghost" onClick={() => setFormOpen(false)}>
              <X size={14} />
            </button>
          </div>
          <div className="dsm-card-body">
            <div className="dsm-form-grid">
              <div className="dsm-field">
                <label className="dsm-field-label">{t('mcp.form.name')}</label>
                <input
                  type="text"
                  className="dsm-input"
                  value={form.name}
                  disabled={form.editing}
                  placeholder="my-mcp-server"
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                />
              </div>

              <div className="dsm-field">
                <label className="dsm-field-label">{t('mcp.form.transport')}</label>
                <div className="dsm-seg">
                  <button
                    type="button"
                    className={`dsm-seg-btn ${form.transport === 'streamable-http' ? 'is-active' : ''}`.trim()}
                    onClick={() => setForm((prev) => ({ ...prev, transport: 'streamable-http' }))}
                  >
                    Streamable HTTP
                  </button>
                  <button
                    type="button"
                    className={`dsm-seg-btn ${form.transport === 'stdio' ? 'is-active' : ''}`.trim()}
                    onClick={() => setForm((prev) => ({ ...prev, transport: 'stdio' }))}
                  >
                    Stdio
                  </button>
                </div>
              </div>

              {form.transport === 'streamable-http' ? (
                <>
                  <div className="dsm-field is-wide">
                    <label className="dsm-field-label">{t('mcp.form.url')}</label>
                    <input
                      type="text"
                      className="dsm-input"
                      value={form.url}
                      placeholder="http://127.0.0.1:3000/mcp"
                      onChange={(e) => setForm((prev) => ({ ...prev, url: e.target.value }))}
                    />
                  </div>
                  <div className="dsm-field is-wide">
                    <div className="dsm-header">
                      <label className="dsm-field-label">{t('mcp.form.headers')}</label>
                      <button
                        type="button"
                        className="dsm-btn dsm-btn-xs"
                        onClick={() =>
                          setForm((prev) => ({ ...prev, headers: [...prev.headers, { key: '', value: '' }] }))
                        }
                      >
                        <Plus size={12} />
                        {t('mcp.form.addRow')}
                      </button>
                    </div>
                    <div className="dsm-kv-list">
                      {form.headers.map((row, index) => (
                        <div key={index} className="dsm-kv-row">
                          <input
                            type="text"
                            className="dsm-input"
                            value={row.key}
                            placeholder="Authorization"
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                headers: prev.headers.map((h, i) => (i === index ? { ...h, key: e.target.value } : h)),
                              }))
                            }
                          />
                          <input
                            type="text"
                            className="dsm-input"
                            value={row.value}
                            placeholder="Bearer ${credential:MY_TOKEN}"
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                headers: prev.headers.map((h, i) => (i === index ? { ...h, value: e.target.value } : h)),
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="dsm-btn dsm-btn-xs dsm-btn-ghost"
                            onClick={() =>
                              setForm((prev) => ({ ...prev, headers: prev.headers.filter((_, i) => i !== index) }))
                            }
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="dsm-field">
                    <label className="dsm-field-label">{t('mcp.form.command')}</label>
                    <input
                      type="text"
                      className="dsm-input"
                      value={form.command}
                      placeholder="npx"
                      onChange={(e) => setForm((prev) => ({ ...prev, command: e.target.value }))}
                    />
                  </div>
                  <div className="dsm-field">
                    <label className="dsm-field-label">{t('mcp.form.args')}</label>
                    <input
                      type="text"
                      className="dsm-input"
                      value={form.argsText}
                      placeholder="-y @modelcontextprotocol/server-filesystem ."
                      onChange={(e) => setForm((prev) => ({ ...prev, argsText: e.target.value }))}
                    />
                  </div>
                  <div className="dsm-field is-wide">
                    <label className="dsm-field-label">{t('mcp.form.cwd')}</label>
                    <input
                      type="text"
                      className="dsm-input"
                      value={form.cwd}
                      placeholder={t('mcp.form.cwdPlaceholder')}
                      onChange={(e) => setForm((prev) => ({ ...prev, cwd: e.target.value }))}
                    />
                  </div>
                  <div className="dsm-field is-wide">
                    <div className="dsm-header">
                      <label className="dsm-field-label">{t('mcp.form.env')}</label>
                      <button
                        type="button"
                        className="dsm-btn dsm-btn-xs"
                        onClick={() => setForm((prev) => ({ ...prev, env: [...prev.env, { key: '', value: '' }] }))}
                      >
                        <Plus size={12} />
                        {t('mcp.form.addRow')}
                      </button>
                    </div>
                    <div className="dsm-kv-list">
                      {form.env.map((row, index) => (
                        <div key={index} className="dsm-kv-row">
                          <input
                            type="text"
                            className="dsm-input"
                            value={row.key}
                            placeholder="API_KEY"
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                env: prev.env.map((h, i) => (i === index ? { ...h, key: e.target.value } : h)),
                              }))
                            }
                          />
                          <input
                            type="text"
                            className="dsm-input"
                            value={row.value}
                            placeholder="${credential:API_KEY}"
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                env: prev.env.map((h, i) => (i === index ? { ...h, value: e.target.value } : h)),
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="dsm-btn dsm-btn-xs dsm-btn-ghost"
                            onClick={() =>
                              setForm((prev) => ({ ...prev, env: prev.env.filter((_, i) => i !== index) }))
                            }
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="dsm-field is-wide">
                <button
                  type="button"
                  className="dsm-btn dsm-btn-xs dsm-btn-ghost"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => setShowAdvanced((v) => !v)}
                >
                  {showAdvanced ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  {t('mcp.form.advanced')}
                </button>
              </div>

              {showAdvanced ? (
                <>
                  <div className="dsm-field">
                    <label className="dsm-field-label">{t('mcp.form.startupTimeout')}</label>
                    <input
                      type="number"
                      className="dsm-input"
                      value={form.startupTimeoutMs}
                      min={1000}
                      max={300000}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, startupTimeoutMs: Number(e.target.value) || 30000 }))
                      }
                    />
                  </div>
                  <div className="dsm-field">
                    <label className="dsm-field-label">{t('mcp.form.toolTimeout')}</label>
                    <input
                      type="number"
                      className="dsm-input"
                      value={form.toolCallTimeoutMs}
                      placeholder="60000"
                      min={1000}
                      max={600000}
                      onChange={(e) => setForm((prev) => ({ ...prev, toolCallTimeoutMs: e.target.value }))}
                    />
                  </div>
                  <div className="dsm-field is-wide">
                    <div className="dsm-check-row">
                      <label className="dsm-check">
                        <input
                          type="checkbox"
                          checked={form.reconnectEnabled}
                          onChange={(e) => setForm((prev) => ({ ...prev, reconnectEnabled: e.target.checked }))}
                        />
                        {t('mcp.form.reconnect')}
                      </label>
                      <label className="dsm-check">
                        <input
                          type="checkbox"
                          checked={form.enabled}
                          onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                        />
                        {t('mcp.form.enableNow')}
                      </label>
                    </div>
                  </div>
                </>
              ) : null}
            </div>

            {draftProbe ? <ProbeResultBanner probe={draftProbe} t={t} /> : null}

            <div className="dsm-form-foot">
              <button
                type="button"
                className="dsm-btn dsm-btn-sm"
                disabled={draftProbing || !form.name.trim()}
                onClick={() => void handleProbeDraft()}
              >
                {draftProbing ? <Loader2 size={13} className="dsm-spin" /> : <Activity size={13} />}
                {t('mcp.probe.testDraft')}
              </button>
              <div className="dsm-actions">
                <button type="button" className="dsm-btn dsm-btn-sm" onClick={() => setFormOpen(false)}>
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="dsm-btn dsm-btn-sm dsm-btn-primary"
                  disabled={!form.name.trim() || busyId === '__save_form__'}
                  onClick={() => void handleSaveForm()}
                >
                  {busyId === '__save_form__' ? <Loader2 size={13} className="dsm-spin" /> : null}
                  {t('common.save')}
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
              placeholder={t('mcp.searchPlaceholder')}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="dsm-tabs">
          {(
            ['all', 'connected', 'attention', 'disabled', 'streamable-http', 'stdio'] as McpFilterTab[]
          ).map((tab) => (
            <button
              key={tab}
              type="button"
              className={`dsm-tab ${filterTab === tab ? 'is-active' : ''}`.trim()}
              onClick={() => setFilterTab(tab)}
            >
              {t(`mcp.filter.${tab}`)}
            </button>
          ))}
        </div>
      </div>

      {/* MCP Server list */}
      {loading && !catalog ? (
        <p className="dsm-empty">{t('mcp.loading')}</p>
      ) : filteredServers.length === 0 ? (
        <p className="dsm-empty">{t('mcp.empty')}</p>
      ) : (
        <div className="dsm-list">
          {filteredServers.map((server) => {
            const isExpanded = expandedId === server.id;
            const isBusy = busyId === server.id;
            const isProbing = Boolean(probingIds[server.id]) || probingAll;
            const confirming = confirmUninstallId === server.id;
            const toolCount = Math.max(server.liveTools.length, server.status.toolCount ?? 0);

            return (
              <div
                key={server.id}
                className={`dsm-item ${server.enabled ? '' : 'is-disabled'}`.trim()}
              >
                <div className="dsm-item-main">
                  <div className="dsm-item-info">
                    <div className="dsm-item-head">
                      <button
                        type="button"
                        className="dsm-btn dsm-btn-xs dsm-btn-ghost"
                        aria-expanded={isExpanded}
                        aria-label={t('mcp.inspect')}
                        onClick={() => setExpandedId(isExpanded ? null : server.id)}
                      >
                        {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      </button>
                      <span className={`dsm-dot ${statusDotClass(server.status.state)}`} aria-hidden="true" />
                      <span className="dsm-item-name">{server.name}</span>
                      <span className={`dsm-badge ${statusBadgeClass(server.status.state)}`}>
                        {t(`mcp.status.${server.status.state}`)}
                      </span>
                      <span className="dsm-badge dsm-badge-neutral">
                        {server.transport === 'stdio' ? 'Stdio' : 'HTTP'}
                      </span>
                      <span className="dsm-badge dsm-badge-neutral">{t(`mcp.origin.${server.origin}`)}</span>
                      {toolCount > 0 ? (
                        <span className="dsm-badge dsm-badge-blue">
                          {t('mcp.toolCount', { count: toolCount })}
                        </span>
                      ) : null}
                    </div>
                    <div className="dsm-item-endpoint" title={server.endpoint}>
                      {server.endpoint}
                    </div>
                  </div>

                  <div className="dsm-item-controls">
                    <button
                      type="button"
                      className="dsm-btn dsm-btn-xs"
                      disabled={isProbing || isBusy}
                      onClick={() => void handleProbeOne(server)}
                    >
                      {isProbing ? <Loader2 size={12} className="dsm-spin" /> : <Activity size={12} />}
                      {t('mcp.probe.test')}
                    </button>

                    {server.restartable ? (
                      <button
                        type="button"
                        className="dsm-btn dsm-btn-xs dsm-btn-ghost"
                        title={t('mcp.restart')}
                        aria-label={t('mcp.restart')}
                        disabled={isBusy}
                        onClick={() => void handleRestart(server)}
                      >
                        <RotateCw size={13} />
                      </button>
                    ) : null}

                    {server.editable ? (
                      <button
                        type="button"
                        className="dsm-btn dsm-btn-xs dsm-btn-ghost"
                        title={t('common.edit')}
                        aria-label={t('common.edit')}
                        disabled={isBusy}
                        onClick={() => {
                          setForm(formFromServer(server));
                          setDraftProbe(null);
                          setImportOpen(false);
                          setFormOpen(true);
                        }}
                      >
                        <Pencil size={13} />
                      </button>
                    ) : null}

                    {confirming ? (
                      <span className="dsm-confirm-bar">
                        <button
                          type="button"
                          className="dsm-btn dsm-btn-xs dsm-btn-danger-solid"
                          disabled={isBusy}
                          onClick={() => void handleUninstall(server)}
                        >
                          {t('mcp.uninstall.confirm')}
                        </button>
                        <button
                          type="button"
                          className="dsm-btn dsm-btn-xs"
                          disabled={isBusy}
                          onClick={() => setConfirmUninstallId(null)}
                        >
                          {t('common.cancel')}
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="dsm-btn dsm-btn-xs dsm-btn-ghost"
                        title={server.removable ? t('mcp.uninstall.action') : t('mcp.uninstall.readonlyHint')}
                        aria-label={t('mcp.uninstall.action')}
                        disabled={!server.removable || isBusy}
                        onClick={() => setConfirmUninstallId(server.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}

                    <button
                      type="button"
                      role="switch"
                      aria-checked={server.enabled}
                      aria-label={server.name}
                      className="dsm-toggle"
                      disabled={!server.toggleable || isBusy}
                      onClick={() => void handleToggle(server, !server.enabled)}
                    >
                      <span className="dsm-toggle-knob" />
                    </button>
                  </div>
                </div>

                {/* Live runtime error banner when failing/reconnecting */}
                {(server.status.state === 'failed' ||
                  server.status.state === 'reconnecting' ||
                  server.status.state === 'waiting-credentials') &&
                server.status.lastError ? (
                  <div className="dsm-probe-box is-fail">
                    <div className="dsm-probe-head">
                      <span className="dsm-probe-title">
                        <AlertCircle size={13} />
                        {t(`mcp.status.${server.status.state}`)}
                        {server.status.attempt && server.status.maxAttempts
                          ? ` (${server.status.attempt}/${server.status.maxAttempts})`
                          : ''}
                      </span>
                    </div>
                    <div className="dsm-probe-msg">{server.status.lastError}</div>
                    <div className="dsm-probe-hint">{t(failureHintKey(server.status.failureKind))}</div>
                  </div>
                ) : null}

                {/* Connectivity probe result card */}
                {server.lastProbe ? <ProbeResultBanner probe={server.lastProbe} t={t} /> : null}

                {/* Expandable config & live tools inspector */}
                {isExpanded ? (
                  <div className="dsm-detail">
                    <div className="dsm-detail-grid">
                      <div className="dsm-detail-field">
                        <span className="dsm-detail-k">{t('mcp.detail.namespace')}</span>
                        <span className="dsm-detail-v is-mono">mcp__{server.name}__*</span>
                      </div>
                      <div className="dsm-detail-field">
                        <span className="dsm-detail-k">{t('mcp.detail.timeouts')}</span>
                        <span className="dsm-detail-v is-mono">
                          startup {server.startupTimeoutMs}ms
                          {server.toolCallTimeoutMs ? ` · call ${server.toolCallTimeoutMs}ms` : ''}
                        </span>
                      </div>
                      {server.entryId ? (
                        <div className="dsm-detail-field is-wide">
                          <span className="dsm-detail-k">{t('mcp.detail.entryId')}</span>
                          <span className="dsm-detail-v is-mono">{server.entryId}</span>
                        </div>
                      ) : null}
                      {server.cwd ? (
                        <div className="dsm-detail-field is-wide">
                          <span className="dsm-detail-k">{t('mcp.form.cwd')}</span>
                          <span className="dsm-detail-v is-mono">{server.cwd}</span>
                        </div>
                      ) : null}
                      {server.headerKeys.length > 0 ? (
                        <div className="dsm-detail-field is-wide">
                          <span className="dsm-detail-k">{t('mcp.form.headers')}</span>
                          <div className="dsm-chip-list">
                            {Object.entries(server.headers).map(([k, v]) => (
                              <span key={k} className="dsm-chip">
                                {k}: {v}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      {server.envKeys.length > 0 ? (
                        <div className="dsm-detail-field is-wide">
                          <span className="dsm-detail-k">{t('mcp.form.env')}</span>
                          <div className="dsm-chip-list">
                            {Object.entries(server.env).map(([k, v]) => (
                              <span key={k} className="dsm-chip">
                                {k}={v}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="dsm-detail-field">
                      <span className="dsm-detail-k">
                        {t('mcp.detail.liveTools', { count: server.liveTools.length })}
                      </span>
                      {server.liveTools.length === 0 ? (
                        <span className="dsm-detail-v">{t('mcp.detail.noLiveTools')}</span>
                      ) : (
                        <div className="dsm-chip-list">
                          {server.liveTools.map((tool) => (
                            <span key={tool} className="dsm-chip">
                              {tool}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
