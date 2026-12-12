import os from 'node:os';
import path from 'node:path';
import Schema from '@deepseek-ai/schemastery';
import { resolveAgentsHome, resolveDshHome } from '@deepseek-ai/dsh-home-paths';
import { getOptionalService } from './cordis-util.js';
import { McpManagerBridgeService } from './mcp-manager.js';
import { SkillManagerRpcService } from './rpc.js';
import { SkillManagerService } from './skill-manager.js';
import { SkillMarketService } from './skill-market.js';
import { SkillManagerStore } from './store.js';

export const name = 'dsh-skill-manager';
export const inject = ['skills', 'tools', 'typertGateway'];

export const Config = Schema.object({
  dataDir: Schema.string().default(''),
  dshHome: Schema.string().default(''),
  agentsHome: Schema.string().default(''),
});

export interface SkillManagerPluginConfig {
  dataDir?: string;
  dshHome?: string;
  agentsHome?: string;
}

function resolveDshRoot(configured?: string): string {
  const trimmed = typeof configured === 'string' ? configured.trim() : '';
  if (trimmed) return path.resolve(trimmed);
  try {
    return resolveDshHome();
  } catch {
    return path.join(os.homedir(), '.dsh');
  }
}

function resolveAgentsRoot(configured?: string): string {
  const trimmed = typeof configured === 'string' ? configured.trim() : '';
  if (trimmed) return path.resolve(trimmed);
  try {
    return resolveAgentsHome();
  } catch {
    return path.join(os.homedir(), '.agents');
  }
}

function resolveDataDir(configured: string | undefined, dshHome: string): string {
  const trimmed = typeof configured === 'string' ? configured.trim() : '';
  if (trimmed) return trimmed;
  return path.join(dshHome, 'dsh-skill-manager');
}

export function apply(ctx: any, config: SkillManagerPluginConfig = {}) {
  const dshHome = resolveDshRoot(config.dshHome);
  const agentsHome = resolveAgentsRoot(config.agentsHome);
  const dataDir = resolveDataDir(config.dataDir, dshHome);

  const store = new SkillManagerStore(dataDir);
  const skillManager = new SkillManagerService(ctx, store, { dshHome, agentsHome });
  const mcpManager = new McpManagerBridgeService(ctx);
  const skillMarket = new SkillMarketService(
    skillManager.dshSkillsDir,
    () => skillManager.notifySkillsChanged(),
    (input, init) => globalThis.fetch(input, init),
    store,
    dataDir,
  );

  // Hook `ctx.skills` for global + per-workspace enable/disable enforcement, restored cleanly on unload.
  ctx.effect(() => skillManager.install(), 'dsh-skill-manager: skill visibility enforcement');
  ctx.effect(() => () => skillMarket.dispose(), 'dsh-skill-manager: skill market lifecycle');

  // Expose Host<->Client Typert RPC service (`dshSkillManager`).
  new SkillManagerRpcService(ctx, skillManager, mcpManager, skillMarket);

  getOptionalService(ctx, 'logger')?.info?.(
    `[dsh-skill-manager] active (skills=${skillManager.dshSkillsDir}, dataDir=${dataDir})`,
  );
}
