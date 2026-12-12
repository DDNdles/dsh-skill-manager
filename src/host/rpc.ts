import { Remote, RemoteError, TypertRemoteService, type RemoteErrorCode, type RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol';
import type { CreateSkillInput, McpServerUpsertInput, WorkspaceOverrideState } from '../core/types.js';
import type { McpManagerBridgeService } from './mcp-manager.js';
import type { SkillManagerService } from './skill-manager.js';
import type { SkillMarketService } from './skill-market.js';

declare module '@deepseek-ai/dsh-typert-protocol/types' {
  interface RemoteErrorDetailsMap {
    'skill-manager/unauthorized': Record<string, unknown>;
    'skill-manager/invalid': Record<string, unknown>;
    'skill-manager/error': Record<string, unknown>;
  }
}

type Payload = Record<string, unknown>;

const MUTATING_ENDPOINTS = new Set([
  'toggleSkill',
  'setSkillOverride',
  'resetWorkspace',
  'addWorkspace',
  'removeWorkspace',
  'uninstallSkill',
  'createSkill',
  'openSkillDirectory',
]);

const OWNER_ENDPOINTS = new Set([
  'listMarketSkills',
  'listMarketSkillsPage',
  'installMarketSkill',
  'listMarketRepositories',
  'addMarketRepository',
  'removeMarketRepository',
  'listMcp',
  'refreshMcp',
  'probeMcp',
  'probeAllMcp',
  'probeMcpDraft',
  'upsertMcp',
  'importMcpJson',
  'toggleMcp',
  'uninstallMcp',
  'restartMcp',
]);

function assertAuthorized(endpoint: string, invocation?: RemoteInvocation): void {
  const peer = invocation?.peer;
  if (OWNER_ENDPOINTS.has(endpoint)) {
    if (peer?.principal?.kind === 'owner' && peer.interactions === 'answer') return;
    throw new RemoteError(
      'skill-manager/unauthorized' as RemoteErrorCode,
      'Only an owner connection with interaction permission may access this setting.',
      { endpoint },
    );
  }
  if (!MUTATING_ENDPOINTS.has(endpoint)) return;
  if (!peer) return;
  const principalKind = peer?.principal?.kind;
  const interactions = peer?.interactions;
  if (principalKind !== undefined && principalKind !== 'owner') {
    throw new RemoteError(
      'skill-manager/unauthorized' as RemoteErrorCode,
      'Only the session owner may modify Skills or MCP servers.',
      { endpoint },
    );
  }
  if (interactions !== undefined && interactions !== 'answer') {
    throw new RemoteError(
      'skill-manager/unauthorized' as RemoteErrorCode,
      'This connection does not have permission to modify Skills or MCP servers.',
      { endpoint },
    );
  }
}

export class SkillManagerRpcService extends TypertRemoteService {
  constructor(
    ctx: any,
    private readonly skillManager: SkillManagerService,
    private readonly mcpManager: McpManagerBridgeService,
    private readonly skillMarket: SkillMarketService,
  ) {
    super(ctx, 'dshSkillManager');
  }

  private async invoke(endpoint: string, payload: Payload = {}, signal?: AbortSignal): Promise<unknown> {
    assertAuthorized(endpoint, this.ctx.invocation);
    try {
      switch (endpoint) {
        case 'listMarketSkills':
          return await this.skillMarket.list({ refresh: payload.refresh === true, signal });
        case 'listMarketSkillsPage':
          return await this.skillMarket.listPage({
            page: typeof payload.page === 'number' ? payload.page : undefined,
            pageSize: typeof payload.pageSize === 'number' ? payload.pageSize : undefined,
            source: typeof payload.source === 'string' ? payload.source : undefined,
            query: typeof payload.query === 'string' ? payload.query : undefined,
            refresh: payload.refresh === true,
            signal,
          });
        case 'installMarketSkill':
          return await this.skillMarket.install(typeof payload.id === 'string' ? payload.id : '', signal);
        case 'listMarketRepositories':
          return this.skillMarket.repositories();
        case 'addMarketRepository':
          return await this.skillMarket.addRepository(
            typeof payload.repository === 'string' ? payload.repository : '',
            typeof payload.directory === 'string' ? payload.directory : '',
            signal,
          );
        case 'removeMarketRepository':
          return this.skillMarket.removeRepository(typeof payload.id === 'string' ? payload.id : '');
        /* ── Skills endpoints ────────────────────────────────────────────── */
        case 'listSkills':
          return await this.skillManager.getCatalog(
            typeof payload.workspacePath === 'string' ? payload.workspacePath : null,
          );
        case 'skillDetail':
          return await this.skillManager.getSkillDetail(
            String(payload.key ?? ''),
            typeof payload.workspacePath === 'string' ? payload.workspacePath : null,
          );
        case 'toggleSkill':
          return await this.skillManager.toggleSkill({
            key: String(payload.key ?? ''),
            enabled: payload.enabled === true,
            workspacePath: typeof payload.workspacePath === 'string' ? payload.workspacePath : null,
            workspaceTitle: typeof payload.workspaceTitle === 'string' ? payload.workspaceTitle : undefined,
          });
        case 'setSkillOverride':
          return await this.skillManager.setWorkspaceOverride({
            key: String(payload.key ?? ''),
            workspacePath: String(payload.workspacePath ?? ''),
            override: normalizeOverride(payload.override),
            workspaceTitle: typeof payload.workspaceTitle === 'string' ? payload.workspaceTitle : undefined,
          });
        case 'resetWorkspace':
          return await this.skillManager.resetWorkspace(String(payload.workspacePath ?? ''));
        case 'addWorkspace':
          return await this.skillManager.addCustomWorkspace(
            String(payload.path ?? ''),
            typeof payload.title === 'string' ? payload.title : undefined,
          );
        case 'removeWorkspace':
          return await this.skillManager.removeCustomWorkspace(String(payload.path ?? ''));
        case 'uninstallSkill':
          return await this.skillManager.uninstallSkill({
            key: String(payload.key ?? ''),
            workspacePath: typeof payload.workspacePath === 'string' ? payload.workspacePath : null,
          });
        case 'createSkill':
          return await this.skillManager.createSkill(payload as unknown as CreateSkillInput);
        case 'openSkillDirectory':
          return await this.skillManager.openSkillDirectory(
            String(payload.path ?? ''),
            typeof payload.workspacePath === 'string' ? payload.workspacePath : null,
          );

        /* ── MCP endpoints ───────────────────────────────────────────────── */
        case 'listMcp':
          return await this.mcpManager.listServers();
        case 'refreshMcp':
          return await this.mcpManager.listServers({ refresh: true });
        case 'upsertMcp':
          return await this.mcpManager.upsertServer(payload as unknown as McpServerUpsertInput);
        case 'importMcpJson':
          return await this.mcpManager.importServersJson(String(payload.json ?? ''));
        case 'toggleMcp':
          return await this.mcpManager.toggleServer(String(payload.id ?? ''), payload.enabled === true);
        case 'uninstallMcp':
          return await this.mcpManager.uninstallServer(String(payload.id ?? ''));
        case 'restartMcp':
          return await this.mcpManager.restartServer(String(payload.id ?? ''));
        case 'probeMcp':
          return await this.mcpManager.probeServerById(
            String(payload.id ?? ''),
            typeof payload.timeoutMs === 'number' ? payload.timeoutMs : 10_000,
            signal,
          );
        case 'probeAllMcp':
          return await this.mcpManager.probeAllServers(
            typeof payload.timeoutMs === 'number' ? payload.timeoutMs : 10_000,
            signal,
          );
        case 'probeMcpDraft':
          return await this.mcpManager.probeDraft(
            payload as unknown as McpServerUpsertInput,
            typeof payload.timeoutMs === 'number' ? payload.timeoutMs : 10_000,
            signal,
          );

        default:
          throw new RemoteError(
            'skill-manager/invalid' as RemoteErrorCode,
            `Unknown dshSkillManager endpoint "${endpoint}".`,
            { endpoint },
          );
      }
    } catch (error) {
      if ((error as any)?.isDSHRemoteError) throw error;
      throw new RemoteError(
        'skill-manager/error' as RemoteErrorCode,
        error instanceof Error ? error.message : String(error),
        { endpoint },
        { cause: error },
      );
    }
  }

  @Remote
  async call(endpoint: string, payload: Payload, signal: AbortSignal) {
    return this.invoke(endpoint, payload, signal);
  }

  @Remote
  async listSkills(payload: Payload, signal: AbortSignal) {
    return this.invoke('listSkills', payload, signal);
  }

  @Remote
  async skillDetail(payload: Payload, signal: AbortSignal) {
    return this.invoke('skillDetail', payload, signal);
  }

  @Remote
  async toggleSkill(payload: Payload, signal: AbortSignal) {
    return this.invoke('toggleSkill', payload, signal);
  }

  @Remote
  async uninstallSkill(payload: Payload, signal: AbortSignal) {
    return this.invoke('uninstallSkill', payload, signal);
  }

  @Remote
  async listMcp(payload: Payload, signal: AbortSignal) {
    return this.invoke('listMcp', payload, signal);
  }

  @Remote
  async refreshMcp(payload: Payload, signal: AbortSignal) {
    return this.invoke('refreshMcp', payload, signal);
  }

  @Remote
  async probeMcp(payload: Payload, signal: AbortSignal) {
    return this.invoke('probeMcp', payload, signal);
  }

  @Remote
  async probeAllMcp(payload: Payload, signal: AbortSignal) {
    return this.invoke('probeAllMcp', payload, signal);
  }
}

function normalizeOverride(raw: unknown): WorkspaceOverrideState {
  if (raw === 'enabled' || raw === 'disabled' || raw === 'inherit') return raw;
  throw new RemoteError('skill-manager/invalid' as RemoteErrorCode, `Invalid override value: ${String(raw)}`, {});
}
