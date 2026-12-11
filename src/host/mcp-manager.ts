import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { type Document, isMap, isSeq, parseDocument, Scalar, visit, type YAMLMap, type YAMLSeq } from 'yaml';
import {
  classifyMcpFailure,
  formatMcpEndpoint,
  parseMcpImportJson,
  redactSensitiveRecord,
  validateAndNormalizeMcpInput,
} from '../core/mcp-validate.js';
import type {
  McpCatalogResponse,
  McpProbeSummary,
  McpRuntimeStatusView,
  McpServerItem,
  McpServerUpsertInput,
  McpTransport,
} from '../core/types.js';
import { getOptionalLoader, getOptionalService } from './cordis-util.js';
import { normalizeDshProbeResult, probeMcpDirect, type DirectProbeConfig } from './mcp-probe.js';

const MCP_CLIENT_PKG = '@deepseek-ai/dsh-mcp-client';
const MCP_MANAGER_PKG = '@deepseek-ai/dsh-mcp-manager';
const DEFAULT_MCP_MANAGER_ENTRY_ID = 'mcp-manager';

interface StandalonePatchEntry {
  id: string;
  serverName: string;
  transport: McpTransport;
  url: string;
  headers: Record<string, string>;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
  startupTimeoutMs: number;
  toolCallTimeoutMs?: number;
  reconnectEnabled: boolean;
  disabled: boolean;
  userInserted: boolean;
}

export class McpManagerBridgeService {
  private readonly probeCache = new Map<string, McpProbeSummary>();
  private readonly autoProbeInFlight = new Map<string, Promise<void>>();
  private readonly lifetime = new AbortController();

  constructor(private readonly ctx: any) {
    if (typeof ctx?.effect === 'function') {
      ctx.effect(() => () => {
        this.lifetime.abort();
      }, 'dsh-skill-manager: mcp auto-probe lifecycle');
    }
  }

  /** Collect every MCP server across `mcpManager` (configured + plugin-registered) and standalone `dsh-mcp-client` rows. */
  async listServers(options?: { refresh?: boolean; skipAutoProbe?: boolean }): Promise<McpCatalogResponse> {
    const mcpManager = this.getMcpManager();
    const liveToolsByServer = this.collectLiveToolsByServer();
    const managedEntryId = this.findMcpManagerEntryId();
    const configuredManaged = this.readManagedServerConfigs(managedEntryId);

    const items: McpServerItem[] = [];
    const seenManagedNames = new Set<string>();
    const pendingAutoProbes: Array<{ item: McpServerItem; promise: Promise<void> }> = [];

    // 1. Managed & plugin-registered servers from `ctx.mcpManager`
    const views: Array<{ name: string; configured: boolean; status: any }> =
      typeof mcpManager?.list === 'function' ? mcpManager.list() : [];
    const viewsByName = new Map(views.map((v) => [v.name, v]));

    const allManagedNames = new Set<string>([
      ...Object.keys(configuredManaged),
      ...views.map((v) => v.name),
    ]);

    for (const serverName of allManagedNames) {
      seenManagedNames.add(serverName);
      const rawCfg = configuredManaged[serverName];
      const view = viewsByName.get(serverName);
      const isConfigured = rawCfg !== undefined;
      const origin = isConfigured ? 'managed' : 'plugin';
      const transport: McpTransport = rawCfg?.transport === 'stdio' ? 'stdio' : 'streamable-http';
      const enabled = isConfigured ? rawCfg.enabled !== false : view?.status?.state !== 'disabled';
      const liveTools = liveToolsByServer.get(serverName) ?? [];
      const id = `${origin}:${serverName}`;
      const lastProbe = this.probeCache.get(id);
      const status = normalizeRuntimeStatus(view?.status, enabled, liveTools.length, lastProbe);

      items.push({
        id,
        name: serverName,
        origin,
        transport,
        enabled,
        editable: isConfigured && this.canMutateManaged(),
        toggleable: isConfigured && this.canMutateManaged(),
        removable: isConfigured && this.canMutateManaged(),
        restartable: typeof mcpManager?.restart === 'function' && enabled,
        endpoint: formatMcpEndpoint({
          transport,
          url: rawCfg?.url,
          command: rawCfg?.command,
          args: rawCfg?.args,
        }),
        command: String(rawCfg?.command ?? ''),
        args: Array.isArray(rawCfg?.args) ? rawCfg.args.map(String) : [],
        envKeys: rawCfg?.env && typeof rawCfg.env === 'object' ? Object.keys(rawCfg.env) : [],
        env: redactSensitiveRecord(rawCfg?.env),
        cwd: String(rawCfg?.cwd ?? ''),
        url: String(rawCfg?.url ?? ''),
        headerKeys: rawCfg?.headers && typeof rawCfg.headers === 'object' ? Object.keys(rawCfg.headers) : [],
        headers: redactSensitiveRecord(rawCfg?.headers),
        startupTimeoutMs: typeof rawCfg?.startupTimeoutMs === 'number' ? rawCfg.startupTimeoutMs : 30_000,
        ...(typeof rawCfg?.toolCallTimeoutMs === 'number' ? { toolCallTimeoutMs: rawCfg.toolCallTimeoutMs } : {}),
        reconnectEnabled: rawCfg?.reconnect?.enabled !== false,
        status,
        liveTools,
        ...(lastProbe ? { lastProbe } : {}),
      });
    }

    // 2. Standalone `@deepseek-ai/dsh-mcp-client` rows (e.g. `magpie-mcp-magpie` in cordis.patch.yml)
    const standaloneEntries = await this.readStandaloneClientEntries();
    for (const entry of standaloneEntries) {
      // Skip child fibers mounted internally by `dsh-mcp-manager`.
      if (seenManagedNames.has(entry.serverName) && !entry.userInserted) continue;
      const loaderEntry = this.findLoaderEntryById(entry.id);
      const liveTools = liveToolsByServer.get(entry.serverName) ?? [];
      const rawStatus = this.readLoaderEntryConnectionStatus(loaderEntry);
      const enabled = !entry.disabled;
      const id = `profile:${entry.id}`;
      const lastProbe = this.probeCache.get(id);
      const status = normalizeRuntimeStatus(rawStatus, enabled, liveTools.length, lastProbe);

      const item: McpServerItem = {
        id,
        name: entry.serverName,
        entryId: entry.id,
        origin: 'profile-client',
        transport: entry.transport,
        enabled,
        editable: false,
        toggleable: this.canMutateProfile(),
        removable: entry.userInserted && this.canMutateProfile(),
        restartable: false,
        endpoint: formatMcpEndpoint({
          transport: entry.transport,
          url: entry.url,
          command: entry.command,
          args: entry.args,
        }),
        command: entry.command,
        args: entry.args,
        envKeys: Object.keys(entry.env),
        env: redactSensitiveRecord(entry.env),
        cwd: entry.cwd,
        url: entry.url,
        headerKeys: Object.keys(entry.headers),
        headers: redactSensitiveRecord(entry.headers),
        startupTimeoutMs: entry.startupTimeoutMs,
        ...(entry.toolCallTimeoutMs !== undefined ? { toolCallTimeoutMs: entry.toolCallTimeoutMs } : {}),
        reconnectEnabled: entry.reconnectEnabled,
        status,
        liveTools,
        ...(lastProbe ? { lastProbe } : {}),
      };
      items.push(item);

      // Older/hoisted `@deepseek-ai/dsh-mcp-client` builds (e.g. 0.2.0-rc.2) do not export `connectionStatusOf`.
      // Probe once on initial load, then allow explicit refreshes to recover a stale failed runtime status.
      const isLoaderInitializing = Boolean(loaderEntry?._initTask) || loaderEntry?.fiber?.state === 1;
      const shouldProbe =
        options?.refresh
          ? item.status.state !== 'connected'
          : rawStatus === undefined && liveTools.length === 0 && !lastProbe;
      if (
        !options?.skipAutoProbe &&
        enabled &&
        shouldProbe &&
        !isLoaderInitializing
      ) {
        pendingAutoProbes.push({ item, promise: this.scheduleAutoProbe(item) });
      }
    }

    // Give fast local MCP servers a brief window (<= 250ms) to settle on the initial listing so the UI
    // renders `connected` immediately without flashing a spinner, while slow/unreachable servers never block.
    if (pendingAutoProbes.length > 0) {
      await waitWithBudget(
        Promise.allSettled(pendingAutoProbes.map((p) => p.promise)),
        250,
      );
      for (const { item } of pendingAutoProbes) {
        const freshProbe = this.probeCache.get(item.id);
        if (freshProbe) {
          item.lastProbe = freshProbe;
          item.status = normalizeRuntimeStatus(undefined, item.enabled, item.liveTools.length, freshProbe);
        }
      }
    }

    items.sort((a, b) => a.name.localeCompare(b.name) || a.origin.localeCompare(b.origin));

    const summary = {
      total: items.length,
      connected: items.filter((s) => s.status.state === 'connected').length,
      disabled: items.filter((s) => !s.enabled || s.status.state === 'disabled').length,
      attention: items.filter(
        (s) => s.status.state === 'failed' || s.status.state === 'reconnecting' || s.status.state === 'waiting-credentials',
      ).length,
      totalTools: items.reduce((acc, s) => acc + Math.max(s.liveTools.length, s.status.toolCount ?? 0), 0),
    };

    return {
      servers: items,
      summary,
      capabilities: {
        hasMcpManager: Boolean(mcpManager),
        canMutateManaged: this.canMutateManaged(),
        canMutateProfile: this.canMutateProfile(),
      },
    };
  }

  /** Create or update a managed MCP server inside `mcp-manager`. */
  async upsertServer(input: McpServerUpsertInput): Promise<McpCatalogResponse> {
    const managedEntryId = this.findMcpManagerEntryId();
    const configured = this.readManagedServerConfigs(managedEntryId);
    const existing = configured[input.name?.trim() ?? ''];
    const { name, entry } = validateAndNormalizeMcpInput(input, existing);

    // Guard against clashing with a plugin-registered server of the same name.
    const catalog = await this.listServers();
    const conflict = catalog.servers.find((s) => s.name === name && s.origin !== 'managed');
    if (conflict) {
      throw new Error(
        `Server name "${name}" is already in use by a ${conflict.origin} MCP server. Choose another name.`,
      );
    }

    await this.writeManagedServer(managedEntryId, name, entry);
    this.probeCache.delete(`managed:${name}`);
    return this.listServers();
  }

  /** Import one or multiple MCP servers from a standard JSON snippet (`{ "mcpServers": { ... } }`). */
  async importServersJson(rawJson: string): Promise<{
    imported: string[];
    errors: Array<{ name: string; message: string }>;
    catalog: McpCatalogResponse;
  }> {
    const parsed = parseMcpImportJson(rawJson);
    const managedEntryId = this.findMcpManagerEntryId();
    const configured = this.readManagedServerConfigs(managedEntryId);
    const imported: string[] = [];
    const errors: Array<{ name: string; message: string }> = [];

    for (const item of parsed) {
      try {
        const { name, entry } = validateAndNormalizeMcpInput(item, configured[item.name]);
        await this.writeManagedServer(managedEntryId, name, entry);
        this.probeCache.delete(`managed:${name}`);
        imported.push(name);
      } catch (error) {
        errors.push({
          name: item.name,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return {
      imported,
      errors,
      catalog: await this.listServers(),
    };
  }

  /** Toggle a managed or standalone `dsh-mcp-client` server enabled/disabled. */
  async toggleServer(id: string, enabled: boolean): Promise<McpCatalogResponse> {
    const catalog = await this.listServers({ skipAutoProbe: true });
    const target = catalog.servers.find((s) => s.id === id);
    if (!target) throw new Error(`MCP server "${id}" not found.`);

    if (target.origin === 'managed') {
      const entryId = this.findMcpManagerEntryId();
      await this.mutateManagedServerEnabled(entryId, target.name, enabled);
      this.probeCache.delete(id);
      return this.listServers();
    }

    if (target.origin === 'profile-client' && target.entryId) {
      await this.editProfilePatchForStandalone(target.entryId, 'toggle', enabled);
      this.probeCache.delete(id);
      return this.listServers();
    }

    throw new Error(`MCP server "${target.name}" is registered by a plugin and cannot be toggled here.`);
  }

  /** Uninstall (delete) a managed or user-inserted profile MCP server. */
  async uninstallServer(id: string): Promise<McpCatalogResponse> {
    const catalog = await this.listServers({ skipAutoProbe: true });
    const target = catalog.servers.find((s) => s.id === id);
    if (!target) throw new Error(`MCP server "${id}" not found.`);
    if (!target.removable) {
      throw new Error(`MCP server "${target.name}" is read-only and cannot be uninstalled.`);
    }

    if (target.origin === 'managed') {
      const entryId = this.findMcpManagerEntryId();
      await this.deleteManagedServer(entryId, target.name);
      this.probeCache.delete(id);
      return this.listServers();
    }

    if (target.origin === 'profile-client' && target.entryId) {
      await this.editProfilePatchForStandalone(target.entryId, 'remove');
      this.probeCache.delete(id);
      return this.listServers();
    }

    throw new Error(`Unsupported MCP server origin: ${target.origin}`);
  }

  /** Restart/reconnect a live managed MCP server via `ctx.mcpManager.restart()`. */
  async restartServer(id: string): Promise<McpCatalogResponse> {
    const catalog = await this.listServers({ skipAutoProbe: true });
    const target = catalog.servers.find((s) => s.id === id);
    if (!target) throw new Error(`MCP server "${id}" not found.`);
    const mcpManager = this.getMcpManager();
    if (!mcpManager || typeof mcpManager.restart !== 'function') {
      throw new Error('DSH MCP Manager service is not active in this profile.');
    }
    await mcpManager.restart(target.name);
    this.probeCache.delete(id);
    return this.listServers();
  }

  /** Run a live connectivity + tool discovery probe against one configured MCP server. */
  async probeServerById(id: string, timeoutMs = 10_000, signal?: AbortSignal): Promise<{
    id: string;
    name: string;
    probe: McpProbeSummary;
    catalog: McpCatalogResponse;
  }> {
    const catalog = await this.listServers({ skipAutoProbe: true });
    const target = catalog.servers.find((s) => s.id === id);
    if (!target) throw new Error(`MCP server "${id}" not found.`);

    const probe = await this.executeProbeForServer(target, timeoutMs, signal);
    this.probeCache.set(id, probe);
    return { id, name: target.name, probe, catalog: await this.listServers({ skipAutoProbe: true }) };
  }

  /** Run connectivity probes across all configured MCP servers in parallel (bounded concurrency). */
  async probeAllServers(timeoutMs = 10_000, signal?: AbortSignal): Promise<{
    results: Record<string, McpProbeSummary>;
    catalog: McpCatalogResponse;
  }> {
    const catalog = await this.listServers({ skipAutoProbe: true });
    const results: Record<string, McpProbeSummary> = {};
    const queue = [...catalog.servers];
    const concurrency = Math.min(4, Math.max(1, queue.length));

    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (queue.length > 0) {
          const item = queue.shift();
          if (!item || signal?.aborted) break;
          const probe = await this.executeProbeForServer(item, timeoutMs, signal);
          this.probeCache.set(item.id, probe);
          results[item.id] = probe;
        }
      }),
    );

    return {
      results,
      catalog: await this.listServers({ skipAutoProbe: true }),
    };
  }

  /** Test connectivity for an unsaved draft MCP server config from the Add/Edit form. */
  async probeDraft(input: McpServerUpsertInput, timeoutMs = 10_000, signal?: AbortSignal): Promise<McpProbeSummary> {
    const managedEntryId = this.findMcpManagerEntryId();
    const existing = this.readManagedServerConfigs(managedEntryId)[input.name?.trim() ?? ''];
    const { name, entry } = validateAndNormalizeMcpInput(input, existing);
    const directCfg: DirectProbeConfig = {
      serverName: name,
      transport: entry.transport,
      url: entry.url,
      headers: entry.headers,
      command: entry.command,
      args: entry.args,
      env: entry.env,
      cwd: entry.cwd,
    };

    const dshProbe = await this.tryProbeViaDshClient(directCfg, timeoutMs, signal);
    if (dshProbe) return dshProbe;
    return probeMcpDirect(directCfg, { timeoutMs, signal });
  }

  private scheduleAutoProbe(target: McpServerItem): Promise<void> {
    const existing = this.autoProbeInFlight.get(target.id);
    if (existing) return existing;

    const run = (async () => {
      try {
        if (this.lifetime.signal.aborted) return;
        const probe = await this.executeProbeForServer(target, 5_000, this.lifetime.signal);
        if (!this.lifetime.signal.aborted) {
          this.probeCache.set(target.id, probe);
        }
      } catch {
        // Auto-probe failures are non-fatal; explicit probe surfaces details.
      } finally {
        this.autoProbeInFlight.delete(target.id);
      }
    })();

    this.autoProbeInFlight.set(target.id, run);
    return run;
  }

  private async executeProbeForServer(
    target: McpServerItem,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<McpProbeSummary> {
    const mcpManager = this.getMcpManager();
    // 1. Managed or plugin-registered server -> use DSH's native `mcpManager.probe()` (full credential expansion + SDK!)
    if ((target.origin === 'managed' || target.origin === 'plugin') && typeof mcpManager?.probe === 'function') {
      try {
        const raw = await mcpManager.probe(target.name, { timeoutMs, signal });
        return normalizeDshProbeResult(raw, 'mcp-manager');
      } catch (error) {
        // Fallback if config is transiently changing or probe threw synchronously.
        const msg = error instanceof Error ? error.message : String(error);
        if (!/unknown server/i.test(msg)) {
          return {
            ok: false,
            stage: 'connect',
            toolNames: [],
            truncated: false,
            durationMs: 0,
            message: msg,
            failureKind: classifyMcpFailure(msg),
            closeConfirmed: true,
            probedAt: Date.now(),
            method: 'mcp-manager',
          };
        }
      }
    }

    // 2. Resolve raw unmasked config (so headers/env with secrets work when probing standalone entries).
    const rawEntry = target.origin === 'profile-client' && target.entryId
      ? (await this.readStandaloneClientEntries()).find((e) => e.id === target.entryId)
      : this.readManagedServerConfigs(this.findMcpManagerEntryId())[target.name];

    const directCfg: DirectProbeConfig = {
      serverName: target.name,
      transport: rawEntry?.transport ?? target.transport,
      url: rawEntry?.url ?? target.url,
      headers: rawEntry?.headers ?? target.headers,
      command: rawEntry?.command ?? target.command,
      args: rawEntry?.args ?? target.args,
      env: rawEntry?.env ?? target.env,
      cwd: rawEntry?.cwd ?? target.cwd,
    };

    // 3. Prefer DSH's `@deepseek-ai/dsh-mcp-client` `probeServer` when available.
    const dshProbe = await this.tryProbeViaDshClient(directCfg, timeoutMs, signal, target.entryId);
    if (dshProbe) return dshProbe;

    // 4. Built-in native MCP JSON-RPC 2.0 direct probe.
    return probeMcpDirect(directCfg, { timeoutMs, signal });
  }

  private async tryProbeViaDshClient(
    config: DirectProbeConfig,
    timeoutMs: number,
    signal?: AbortSignal,
    entryId?: string,
  ): Promise<McpProbeSummary | null> {
    const resolveExports = (entry: any): any => {
      const mod = entry?.moduleNamespace;
      if (mod && typeof mod.probeServer === 'function' && typeof mod.Config === 'function') return mod;
      const rt = entry?.fiber?.runtime;
      if (rt && typeof rt.probeServer === 'function' && typeof rt.Config === 'function') return rt;
      return undefined;
    };

    let clientRuntime: any;
    if (entryId) {
      clientRuntime = resolveExports(this.findLoaderEntryById(entryId));
    }
    if (!clientRuntime) {
      const loaderEntries = this.getLoaderEntries();
      for (const entry of loaderEntries) {
        if (entry?.options?.name !== MCP_CLIENT_PKG) continue;
        const resolved = resolveExports(entry);
        if (resolved) {
          clientRuntime = resolved;
          break;
        }
      }
    }
    if (!clientRuntime || typeof clientRuntime.probeServer !== 'function' || typeof clientRuntime.Config !== 'function') {
      return null;
    }
    try {
      const clientConfig =
        config.transport === 'stdio'
          ? clientRuntime.Config({
              transport: 'stdio',
              serverName: config.serverName,
              command: config.command ?? '',
              args: config.args ?? [],
              env: config.env ?? {},
              cwd: config.cwd ?? '',
              expandTemplates: true,
              failOnStartupError: false,
            })
          : clientRuntime.Config({
              transport: 'streamable-http',
              serverName: config.serverName,
              url: config.url ?? '',
              headers: config.headers ?? {},
              expandTemplates: true,
              failOnStartupError: false,
            });
      const raw = await clientRuntime.probeServer(this.ctx, clientConfig, { timeoutMs, signal });
      return normalizeDshProbeResult(raw, 'mcp-client');
    } catch {
      return null;
    }
  }

  private getMcpManager(): any {
    return getOptionalService(this.ctx, 'mcpManager');
  }

  private getLoaderEntries(): any[] {
    const loader = getOptionalLoader(this.ctx);
    if (!loader || typeof loader.entries !== 'function') return [];
    try {
      return [...loader.entries()];
    } catch {
      return [];
    }
  }

  private findLoaderEntryById(id: string): any | undefined {
    return this.getLoaderEntries().find((entry) => entry?.options?.id === id);
  }

  private findMcpManagerEntryId(): string {
    const loaderEntries = this.getLoaderEntries();
    const match = loaderEntries.find(
      (entry) => entry?.options?.name === MCP_MANAGER_PKG || entry?.options?.id === DEFAULT_MCP_MANAGER_ENTRY_ID,
    );
    return match?.options?.id ?? DEFAULT_MCP_MANAGER_ENTRY_ID;
  }

  private canMutateManaged(): boolean {
    const settings = getOptionalService(this.ctx, 'settings');
    const configEditor = getOptionalService(this.ctx, 'configEditor');
    return Boolean(
      (settings && typeof settings.mutate === 'function') ||
        (configEditor && typeof configEditor.edit === 'function'),
    );
  }

  private canMutateProfile(): boolean {
    const profile = getOptionalService(this.ctx, 'profileContext');
    return typeof profile?.patchPath === 'string' && profile.patchPath.length > 0;
  }

  private readManagedServerConfigs(entryId: string): Record<string, any> {
    // 1. Prefer live volatile config directly from `ctx.mcpManager.config.servers`
    const mcpManager = this.getMcpManager();
    const liveServers = mcpManager?.config?.servers;
    if (liveServers) {
      const resolved = typeof liveServers.get === 'function' ? liveServers.get() : liveServers;
      if (resolved && typeof resolved === 'object') {
        return { ...resolved };
      }
    }

    // 2. Fallback to `ctx.settings.describe()`
    const settings = getOptionalService(this.ctx, 'settings');
    if (settings && typeof settings.describe === 'function') {
      try {
        const desc = settings.describe({ redactSecrets: false })?.find((row: any) => row.ns === entryId);
        if (desc?.value?.servers && typeof desc.value.servers === 'object') {
          return { ...desc.value.servers };
        }
      } catch {
        // Ignore settings read failures.
      }
    }

    return {};
  }

  private async writeManagedServer(entryId: string, serverName: string, entry: object): Promise<void> {
    const settings = getOptionalService(this.ctx, 'settings');
    if (settings && typeof settings.mutate === 'function') {
      await settings.mutate(entryId, [{ op: 'set', path: ['servers', serverName], value: entry }]);
      return;
    }
    const configEditor = getOptionalService(this.ctx, 'configEditor');
    if (configEditor && typeof configEditor.entries === 'function' && typeof configEditor.edit === 'function') {
      const target = configEditor.entries().find((row: any) => row?.options?.id === entryId);
      if (!target) throw new Error(`Configurable entry "${entryId}" not found in active profile.`);
      await configEditor.edit(target, (current: Record<string, unknown>) => {
        const servers = isPlainObject(current.servers) ? { ...current.servers } : {};
        servers[serverName] = entry;
        return { ...current, servers };
      });
      return;
    }
    throw new Error('This DSH profile does not expose live settings editing for mcp-manager.');
  }

  private async mutateManagedServerEnabled(entryId: string, serverName: string, enabled: boolean): Promise<void> {
    const settings = getOptionalService(this.ctx, 'settings');
    if (settings && typeof settings.mutate === 'function') {
      await settings.mutate(entryId, [{ op: 'set', path: ['servers', serverName, 'enabled'], value: enabled }]);
      return;
    }
    const configEditor = getOptionalService(this.ctx, 'configEditor');
    if (configEditor && typeof configEditor.entries === 'function' && typeof configEditor.edit === 'function') {
      const target = configEditor.entries().find((row: any) => row?.options?.id === entryId);
      if (!target) throw new Error(`Configurable entry "${entryId}" not found in active profile.`);
      await configEditor.edit(target, (current: Record<string, unknown>) => {
        const servers = isPlainObject(current.servers) ? { ...current.servers } : {};
        const prev = isPlainObject(servers[serverName]) ? { ...(servers[serverName] as Record<string, unknown>) } : {};
        servers[serverName] = { ...prev, enabled };
        return { ...current, servers };
      });
      return;
    }
    throw new Error('This DSH profile does not expose live settings editing for mcp-manager.');
  }

  private async deleteManagedServer(entryId: string, serverName: string): Promise<void> {
    const settings = getOptionalService(this.ctx, 'settings');
    if (settings && typeof settings.mutate === 'function') {
      await settings.mutate(entryId, [{ op: 'unset', path: ['servers', serverName] }]);
      return;
    }
    const configEditor = getOptionalService(this.ctx, 'configEditor');
    if (configEditor && typeof configEditor.entries === 'function' && typeof configEditor.edit === 'function') {
      const target = configEditor.entries().find((row: any) => row?.options?.id === entryId);
      if (!target) throw new Error(`Configurable entry "${entryId}" not found in active profile.`);
      await configEditor.edit(target, (current: Record<string, unknown>) => {
        const servers = isPlainObject(current.servers) ? { ...current.servers } : {};
        delete servers[serverName];
        return { ...current, servers };
      });
      return;
    }
    throw new Error('This DSH profile does not expose live settings editing for mcp-manager.');
  }

  private collectLiveToolsByServer(): Map<string, string[]> {
    const map = new Map<string, string[]>();
    const tools = getOptionalService(this.ctx, 'tools');
    if (!tools || typeof tools.definitions !== 'function') return map;
    try {
      for (const def of tools.definitions()) {
        const name = typeof def?.name === 'string' ? def.name : '';
        if (!name.startsWith('mcp__')) continue;
        const rest = name.slice(5);
        const sep = rest.indexOf('__');
        if (sep <= 0) continue;
        const serverName = rest.slice(0, sep);
        const rawToolName = rest.slice(sep + 2);
        const list = map.get(serverName) ?? [];
        list.push(rawToolName);
        map.set(serverName, list);
      }
    } catch {
      // Ignore tool listing errors.
    }
    for (const list of map.values()) list.sort();
    return map;
  }

  private readLoaderEntryConnectionStatus(entry: any): any | undefined {
    if (!entry?.fiber) return undefined;
    try {
      const statusFn = entry.moduleNamespace?.connectionStatusOf ?? entry.fiber.runtime?.connectionStatusOf;
      if (typeof statusFn === 'function') {
        const cell = statusFn(entry.fiber);
        return cell?.current?.();
      }
    } catch {
      // Ignore status lookup failures.
    }
    return undefined;
  }

  /**
   * Discover standalone `@deepseek-ai/dsh-mcp-client` rows from both live Cordis loader
   * AND the profile's `cordis.patch.yml` (so disabled entries remain visible & toggleable).
   */
  private async readStandaloneClientEntries(): Promise<StandalonePatchEntry[]> {
    const byId = new Map<string, StandalonePatchEntry>();

    // 1. Live loader entries
    for (const entry of this.getLoaderEntries()) {
      const opts = entry?.options;
      if (!opts || opts.name !== MCP_CLIENT_PKG || typeof opts.id !== 'string') continue;
      const cfg = isPlainObject(opts.config) ? opts.config : {};
      const serverName = typeof cfg.serverName === 'string' && cfg.serverName.trim() ? cfg.serverName.trim() : opts.id;
      const transport: McpTransport = cfg.transport === 'stdio' ? 'stdio' : 'streamable-http';
      const isDisabled = typeof entry.disabled === 'boolean' ? entry.disabled : opts.disabled === true;
      byId.set(opts.id, {
        id: opts.id,
        serverName,
        transport,
        url: typeof cfg.url === 'string' ? cfg.url : '',
        headers: toStringMap(cfg.headers),
        command: typeof cfg.command === 'string' ? cfg.command : '',
        args: Array.isArray(cfg.args) ? cfg.args.map(String) : [],
        env: toStringMap(cfg.env),
        cwd: typeof cfg.cwd === 'string' ? cfg.cwd : '',
        startupTimeoutMs: typeof cfg.startupTimeoutMs === 'number' ? cfg.startupTimeoutMs : 30_000,
        ...(typeof cfg.toolCallTimeoutMs === 'number' ? { toolCallTimeoutMs: cfg.toolCallTimeoutMs } : {}),
        reconnectEnabled: (cfg.reconnect as any)?.enabled !== false,
        disabled: isDisabled,
        userInserted: false,
      });
    }

    // 2. Profile patch file (`cordis.patch.yml`)
    const profile = getOptionalService(this.ctx, 'profileContext');
    const patchPath = typeof profile?.patchPath === 'string' ? profile.patchPath : '';
    if (patchPath && existsSync(patchPath)) {
      try {
        const raw = await fs.readFile(patchPath, 'utf8');
        const parsed = parseStandaloneRowsFromPatchYaml(raw);
        for (const row of parsed.inserted) {
          const existing = byId.get(row.id);
          const patchDisabled = parsed.disabledOverrides.has(row.id)
            ? parsed.disabledOverrides.get(row.id)!
            : row.disabled;
          byId.set(row.id, {
            ...(existing ?? row),
            ...row,
            userInserted: true,
            disabled: patchDisabled,
          });
        }
        for (const [id, disabled] of parsed.disabledOverrides) {
          const existing = byId.get(id);
          if (existing) existing.disabled = disabled;
        }
      } catch {
        // Ignore unreadable patch file.
      }
    }

    return [...byId.values()];
  }

  /** Safely toggle or remove a standalone `dsh-mcp-client` row in `cordis.patch.yml` and reconcile live. */
  private async editProfilePatchForStandalone(
    entryId: string,
    action: 'toggle' | 'remove',
    enabled?: boolean,
  ): Promise<void> {
    const profile = getOptionalService(this.ctx, 'profileContext');
    const patchPath = typeof profile?.patchPath === 'string' ? profile.patchPath : '';
    if (!patchPath) {
      throw new Error('No profile patch path is available to modify standalone MCP entries.');
    }

    const hmr = getOptionalService(this.ctx, 'hmr');
    const run = async (): Promise<void> => {
      const before = existsSync(patchPath) ? await fs.readFile(patchPath, 'utf8') : '[]\n';
      const nextYaml = transformStandalonePatchYaml(before, entryId, action, enabled);
      await writePatchFileAtomic(patchPath, nextYaml);

      if (hmr && typeof hmr.reconcileProfile === 'function') {
        try {
          const requiredIds = action === 'toggle' && enabled ? [entryId] : [];
          await hmr.reconcileProfile(requiredIds);
        } catch (error) {
          await writePatchFileAtomic(patchPath, before).catch(() => undefined);
          await hmr.reconcileProfile([]).catch(() => undefined);
          throw error;
        }
        return;
      }

      // Fallback when HMR is not active (e.g. custom host exposing `@deepseek-ai/dsh-app-boot`).
      await this.reconcileProfileBestEffort(profile);
    };

    if (hmr && typeof hmr.runExclusive === 'function') {
      await hmr.runExclusive(run);
    } else {
      await run();
    }
  }

  private async reconcileProfileBestEffort(profile: any): Promise<void> {
    try {
      const bootMod: any = await import('@deepseek-ai/dsh-app-boot' as string);
      if (typeof bootMod?.readProfilePatches === 'function' && typeof bootMod?.reconcileProfilePatches === 'function') {
        const patches = bootMod.readProfilePatches('dsh', profile);
        await bootMod.reconcileProfilePatches(this.ctx.root, patches, 'dsh');
      }
    } catch {
      // If dynamic app-boot import isn't resolvable in a custom host, HMR or next restart reconciles the patch.
    }
  }
}

export function parseStandaloneRowsFromPatchYaml(rawYaml: string): {
  inserted: StandalonePatchEntry[];
  disabledOverrides: Map<string, boolean>;
} {
  const inserted: StandalonePatchEntry[] = [];
  const disabledOverrides = new Map<string, boolean>();
  const doc = parseDocument(rawYaml, {
    customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: (v: string) => ({ __jsExpr: v }) }],
  });
  const data = doc.toJS();
  if (!Array.isArray(data)) return { inserted, disabledOverrides };

  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    if (Array.isArray(item.insert)) {
      for (const row of item.insert) {
        if (!row || typeof row !== 'object' || row.name !== MCP_CLIENT_PKG || typeof row.id !== 'string') continue;
        const cfg = isPlainObject(row.config) ? row.config : {};
        const transport: McpTransport = cfg.transport === 'stdio' ? 'stdio' : 'streamable-http';
        inserted.push({
          id: row.id,
          serverName: typeof cfg.serverName === 'string' && cfg.serverName.trim() ? cfg.serverName.trim() : row.id,
          transport,
          url: typeof cfg.url === 'string' ? cfg.url : '',
          headers: toStringMap(cfg.headers),
          command: typeof cfg.command === 'string' ? cfg.command : '',
          args: Array.isArray(cfg.args) ? cfg.args.map(String) : [],
          env: toStringMap(cfg.env),
          cwd: typeof cfg.cwd === 'string' ? cfg.cwd : '',
          startupTimeoutMs: typeof cfg.startupTimeoutMs === 'number' ? cfg.startupTimeoutMs : 30_000,
          ...(typeof cfg.toolCallTimeoutMs === 'number' ? { toolCallTimeoutMs: cfg.toolCallTimeoutMs } : {}),
          reconnectEnabled: (cfg.reconnect as any)?.enabled !== false,
          disabled: row.disabled === true,
          userInserted: true,
        });
      }
    } else if (typeof item.id === 'string' && typeof item.disabled === 'boolean') {
      disabledOverrides.set(item.id, item.disabled);
    }
  }
  return { inserted, disabledOverrides };
}

/**
 * Pure YAML AST editor for `cordis.patch.yml` preserving user comments and `!!js` tags.
 */
export function transformStandalonePatchYaml(
  rawYaml: string,
  entryId: string,
  action: 'toggle' | 'remove',
  enabled?: boolean,
): string {
  const doc = parseDocument(rawYaml || '[]\n', {
    customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: (v: string) => ({ __jsExpr: v }) }],
  }) as unknown as Document;
  if (doc.errors.length > 0) {
    throw doc.errors[0];
  }
  if (!isSeq(doc.contents)) {
    throw new Error('cordis.patch.yml must be a YAML sequence.');
  }
  const rootSeq = doc.contents as YAMLSeq<unknown>;
  rootSeq.flow = false;

  let touchedInsertedRow = false;

  // Pass 1: Update any matching row inside an `- insert:` block first so we know whether it is user-inserted.
  for (let i = rootSeq.items.length - 1; i >= 0; i -= 1) {
    const item = rootSeq.items[i];
    if (!isMap(item)) continue;
    const itemMap = item as YAMLMap<unknown, unknown>;

    const insertNode = itemMap.get('insert', true);
    if (!isSeq(insertNode)) continue;
    const insertSeq = insertNode as YAMLSeq<unknown>;
    for (let j = insertSeq.items.length - 1; j >= 0; j -= 1) {
      const row = insertSeq.items[j];
      if (!isMap(row)) continue;
      const rowMap = row as YAMLMap<unknown, unknown>;
      if (rowMap.get('id') !== entryId) continue;
      touchedInsertedRow = true;
      if (action === 'remove') {
        insertSeq.delete(j);
      } else if (enabled) {
        rowMap.delete('disabled');
      } else {
        rowMap.set('disabled', true);
      }
    }
    if (action === 'remove' && insertSeq.items.length === 0 && itemMap.items.length === 1) {
      rootSeq.delete(i);
    }
  }

  // Pass 2: Clean up or update top-level `- id: <entryId>` override rows.
  for (let i = rootSeq.items.length - 1; i >= 0; i -= 1) {
    const item = rootSeq.items[i];
    if (!isMap(item)) continue;
    const itemMap = item as YAMLMap<unknown, unknown>;
    if (itemMap.has('insert')) continue;
    if (itemMap.get('id') !== entryId) continue;

    if (action === 'remove') {
      rootSeq.delete(i);
    } else if (touchedInsertedRow) {
      // Remove redundant top-level disabled override when we updated the inserted row directly.
      itemMap.delete('disabled');
      if (itemMap.items.length <= Number(itemMap.has('id')) + Number(itemMap.has('name'))) {
        rootSeq.delete(i);
      }
    } else if (enabled) {
      itemMap.delete('disabled');
      if (itemMap.items.length <= Number(itemMap.has('id')) + Number(itemMap.has('name'))) {
        rootSeq.delete(i);
      }
    } else {
      itemMap.set('disabled', true);
    }
  }

  // If disabling an inherited bundle entry that has no row in cordis.patch.yml yet, append a patch row.
  if (action === 'toggle' && !enabled && !touchedInsertedRow) {
    const hasOverride = rootSeq.items.some(
      (item) => isMap(item) && !(item as YAMLMap<unknown, unknown>).has('insert') && (item as YAMLMap<unknown, unknown>).get('id') === entryId,
    );
    if (!hasOverride) {
      rootSeq.add(doc.createNode({ id: entryId, disabled: true }));
    }
  }

  // Restore `!!js` tags before serializing if any map wrapper exists.
  visit(doc, {
    Map(_key, node) {
      if (node.items.length !== 1) return;
      const expr = node.get('__jsExpr');
      if (typeof expr !== 'string') return;
      const scalar = new Scalar(expr);
      scalar.tag = 'tag:yaml.org,2002:js';
      return scalar;
    },
  });

  return String(doc);
}

function normalizeRuntimeStatus(
  raw: any,
  enabled: boolean,
  liveToolCount: number,
  lastProbe?: McpProbeSummary,
): McpRuntimeStatusView {
  if (!enabled) {
    return { state: 'disabled' };
  }
  const fallbackFromLiveOrProbe = (): McpRuntimeStatusView => {
    if (liveToolCount > 0) {
      return { state: 'connected', toolCount: liveToolCount };
    }
    if (lastProbe?.ok) {
      return {
        state: 'connected',
        toolCount: lastProbe.toolNames.length,
        connectedAt: lastProbe.probedAt,
      };
    }
    if (lastProbe && !lastProbe.ok) {
      return {
        state: 'failed',
        ...(lastProbe.message ? { lastError: lastProbe.message } : {}),
        failureKind: lastProbe.failureKind ?? classifyMcpFailure(lastProbe.message),
      };
    }
    return { state: 'connecting', attempt: 0 };
  };

  if (!raw || typeof raw !== 'object') {
    return fallbackFromLiveOrProbe();
  }
  switch (raw.state) {
    case 'connected':
      return {
        state: 'connected',
        toolCount: typeof raw.toolCount === 'number' ? raw.toolCount : liveToolCount,
        ...(typeof raw.connectedAt === 'number' ? { connectedAt: raw.connectedAt } : {}),
      };
    case 'connecting':
      if (liveToolCount > 0 || lastProbe) {
        return fallbackFromLiveOrProbe();
      }
      return {
        state: 'connecting',
        attempt: typeof raw.attempt === 'number' ? raw.attempt : 0,
      };
    case 'reconnecting':
      return {
        state: 'reconnecting',
        attempt: typeof raw.attempt === 'number' ? raw.attempt : 1,
        maxAttempts: typeof raw.maxAttempts === 'number' ? raw.maxAttempts : 5,
        nextRetryAtMs: typeof raw.nextRetryAtMs === 'number' ? raw.nextRetryAtMs : Date.now(),
        lastError: typeof raw.lastError === 'string' ? raw.lastError : undefined,
        failureKind: classifyMcpFailure(raw.lastError),
      };
    case 'waiting-credentials':
      return {
        state: 'waiting-credentials',
        lastError: typeof raw.lastError === 'string' ? raw.lastError : undefined,
        failureKind: 'auth',
      };
    case 'disabled':
      return { state: 'disabled' };
    case 'closed':
      return { state: 'closed' };
    case 'failed': {
      if (lastProbe?.ok) return fallbackFromLiveOrProbe();
      const lastError =
        typeof raw.lastError === 'string'
          ? raw.lastError
          : typeof raw.result?.cleanupError === 'string'
            ? raw.result.cleanupError
            : undefined;
      return {
        state: 'failed',
        reason: typeof raw.reason === 'string' ? raw.reason : undefined,
        ...(lastError ? { lastError } : {}),
        failureKind: classifyMcpFailure(lastError, raw.reason),
      };
    }
    default:
      return fallbackFromLiveOrProbe();
  }
}

async function waitWithBudget(task: Promise<unknown>, budgetMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      task,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, budgetMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function writePatchFileAtomic(patchPath: string, content: string): Promise<void> {
  const tmpPath = `${patchPath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
  try {
    await fs.rename(tmpPath, patchPath);
  } catch {
    await fs.writeFile(patchPath, content, { encoding: 'utf8', mode: 0o600 });
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toStringMap(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = typeof v === 'string' ? v : String(v ?? '');
  }
  return out;
}
