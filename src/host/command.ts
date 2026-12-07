import { getOptionalService } from './cordis-util.js';
import type { McpManagerBridgeService } from './mcp-manager.js';
import type { SkillManagerService } from './skill-manager.js';

/**
 * Register optional `/skill-manager` slash command for quick status and MCP connectivity probing.
 */
export function registerSkillManagerCommand(
  ctx: any,
  skillManager: SkillManagerService,
  mcpManager: McpManagerBridgeService,
): () => void {
  const commands = getOptionalService(ctx, 'commands');
  if (!commands || typeof commands.register !== 'function') {
    return () => undefined;
  }

  return commands.register({
    name: 'skill-manager',
    description: 'Inspect skills, per-workspace skill overrides, and MCP server connectivity',
    input: {
      hint: '[status | skills | mcp | probe [name]]',
    },
    handler: async (input: {
      agent?: { cwd?: string; session?: { id?: string; cwd?: string; header?: { cwd?: string } } };
      rawInput?: string;
      signal?: AbortSignal;
    }) => {
      const raw = typeof input?.rawInput === 'string' ? input.rawInput.trim() : '';
      const [sub = 'status', ...rest] = raw ? raw.split(/\s+/) : ['status'];
      const target = rest.join(' ').trim();
      const sessionCwd: string | undefined =
        input?.agent?.session?.header?.cwd ??
        input?.agent?.session?.cwd ??
        input?.agent?.cwd ??
        undefined;

      switch (sub.toLowerCase()) {
        case 'skills': {
          const catalog = await skillManager.getCatalog(sessionCwd ?? null);
          const lines = [
            `Skills (${catalog.workspacePath ? `workspace: ${catalog.workspaceTitle}` : 'global'}): ${catalog.summary.enabled}/${catalog.summary.total} enabled, ${catalog.summary.overrideCount} workspace overrides`,
            ...catalog.skills.map(
              (s) =>
                `- [${s.enabled ? 'ON' : 'OFF'}] ${s.name} (${s.source}${s.workspaceOverride !== 'inherit' ? `, override:${s.workspaceOverride}` : ''})`,
            ),
          ];
          return { kind: 'success', text: lines.join('\n') };
        }
        case 'mcp': {
          const catalog = await mcpManager.listServers();
          const lines = [
            `MCP Servers: ${catalog.summary.connected}/${catalog.summary.total} connected (${catalog.summary.totalTools} live tools)`,
            ...catalog.servers.map(
              (s) =>
                `- [${s.status.state}] ${s.name} (${s.transport}, ${s.origin}) · ${s.liveTools.length} tools · ${s.endpoint}`,
            ),
          ];
          return { kind: 'success', text: lines.join('\n') };
        }
        case 'probe': {
          const catalog = await mcpManager.listServers();
          if (target) {
            const match = catalog.servers.find((s) => s.name === target || s.id === target);
            if (!match) {
              return { kind: 'error', text: `MCP server "${target}" not found.` };
            }
            const { probe } = await mcpManager.probeServerById(match.id, 10_000, input?.signal);
            const summary = probe.ok
              ? `OK (${probe.durationMs}ms, ${probe.toolNames.length} tools${probe.serverInfo ? `, ${probe.serverInfo.name} ${probe.serverInfo.version}` : ''})`
              : `FAILED at ${probe.stage ?? 'connect'} (${probe.durationMs}ms): ${probe.message ?? 'Unknown error'}`;
            return { kind: probe.ok ? 'success' : 'error', text: `MCP probe [${match.name}]: ${summary}` };
          }
          const { results } = await mcpManager.probeAllServers(10_000, input?.signal);
          const lines = catalog.servers.map((s) => {
            const r = results[s.id];
            if (!r) return `- ${s.name}: skipped`;
            return r.ok
              ? `- [OK] ${s.name} · ${r.durationMs}ms · ${r.toolNames.length} tools`
              : `- [FAIL] ${s.name} · ${r.stage ?? 'connect'} · ${r.durationMs}ms · ${r.message ?? ''}`;
          });
          return {
            kind: 'success',
            text: lines.length > 0 ? `MCP Connectivity Probe:\n${lines.join('\n')}` : 'No MCP servers configured.',
          };
        }
        default: {
          const [skillsCatalog, mcpCatalog] = await Promise.all([
            skillManager.getCatalog(sessionCwd ?? null),
            mcpManager.listServers(),
          ]);
          return {
            kind: 'success',
            text: [
              `dsh-skill-manager`,
              `Skills: ${skillsCatalog.summary.enabled}/${skillsCatalog.summary.total} enabled (${skillsCatalog.summary.overrideCount} workspace overrides, ${skillsCatalog.workspaces.length} workspaces)`,
              `MCP: ${mcpCatalog.summary.connected}/${mcpCatalog.summary.total} connected (${mcpCatalog.summary.totalTools} live tools)`,
              `Manage in Settings → Skills / Settings → MCP Servers.`,
            ].join('\n'),
          };
        }
      }
    },
  });
}
