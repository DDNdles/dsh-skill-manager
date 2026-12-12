import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Context } from '@deepseek-ai/cordis';
import { TypertRegistry } from '@deepseek-ai/dsh-typert-registry';
import { TypertGatewayService } from '@deepseek-ai/dsh-api-gateway';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const installRoot = path.join(root, '.tmp-install');
const extractDir = path.join(installRoot, 'package');
const home = path.join(installRoot, 'home');
const dshHome = path.join(home, '.dsh');
const agentsHome = path.join(home, '.agents');

const RPC_ENDPOINTS = [
  'call',
  'listSkills',
  'skillDetail',
  'toggleSkill',
  'uninstallSkill',
  'listMcp',
  'refreshMcp',
  'probeMcp',
  'probeAllMcp',
];

let fiber: any;
let ctx: any;
let gateway: TypertGatewayService;
let tarball: string;
const registeredCommands: any[] = [];

beforeAll(async () => {
  tarball = process.env.DSH_SKILL_MANAGER_TARBALL ?? packTarball();
  expect(fs.existsSync(tarball), `tarball must exist: ${tarball}`).toBe(true);
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });
  fs.mkdirSync(path.join(dshHome, 'skills', 'sample-skill'), { recursive: true });
  fs.mkdirSync(path.join(agentsHome, 'skills'), { recursive: true });
  fs.writeFileSync(
    path.join(dshHome, 'skills', 'sample-skill', 'SKILL.md'),
    '---\nname: sample-skill\ndescription: Smoke test skill\n---\n# Sample\n',
    'utf8',
  );
  extractTarball(tarball);

  const pluginPath = path.join(extractDir, 'package', 'dist', 'host', 'index.js');
  expect(fs.existsSync(pluginPath), 'packed host entry must exist').toBe(true);
  const plugin = await import(pathToFileURL(pluginPath).href);

  ctx = new Context();
  new TypertRegistry(ctx);
  ctx.provide('remoteAccess', { decide: () => ({ kind: 'allow' }) });
  gateway = new TypertGatewayService(ctx, {
    websocketHeartbeatIntervalMs: 2000,
    streamInboxBytes: 262144,
    websocketCompression: 'deflate',
  });

  ctx.provide('skills', {
    registerProvider: () => ({ invalidate: () => undefined, dispose: () => undefined }),
    list: async () => [],
    snapshot: async () => ({ version: 1, skills: [] }),
    get: async () => undefined,
  });
  ctx.provide('tools', {
    register: () => () => undefined,
    definitions: () => [],
    get: () => undefined,
  });
  ctx.provide('commands', {
    register: (definition: any) => {
      if (typeof definition?.handler !== 'function') {
        throw new Error(`command "${definition?.name}" handler must be a function`);
      }
      registeredCommands.push(definition);
      return () => undefined;
    },
  });

  fiber = ctx.plugin(plugin, {
    dataDir: path.join(home, 'state'),
    dshHome,
    agentsHome,
  });
  await fiber;
}, 120000);

afterAll(async () => {
  try {
    await fiber?.dispose?.();
  } catch {
    // Already disposed.
  }
  fs.rmSync(installRoot, { recursive: true, force: true });
});

describe('packed dsh-skill-manager in a minimal dsh context', () => {
  test('the tarball carries every runtime, locale, and plugin-detail file', () => {
    for (const relative of [
      'dist/host/index.js',
      'dist/client.js',
      'icon.svg',
      'cordis.patch.yml',
      'README.md',
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
      'docs/DETAIL.zh.md',
      'docs/DETAIL.md',
      'docs/preview.zh.svg',
      'docs/preview.svg',
      'locale/de.json',
      'locale/en.json',
      'locale/es.json',
      'locale/fr.json',
      'locale/ja.json',
      'locale/pt.json',
      'locale/ru.json',
      'locale/zh.json',
    ]) {
      expect(fs.existsSync(path.join(extractDir, 'package', relative)), `${relative} must be in the tarball`).toBe(
        true,
      );
    }
  });

  test('the packed manifest stays inside the engines.dsh window', () => {
    const installed = JSON.parse(fs.readFileSync(path.join(extractDir, 'package', 'package.json'), 'utf8'));
    expect(installed.engines.dsh).toBe('>=0.2.2-rc.1 <0.3.0');
    expect(installed.peerDependencies['@deepseek-ai/cordis']).toBe('>=4.1.0 <5.0.0');
    expect(installed.peerDependencies['@deepseek-ai/schemastery']).toBe('>=3.19.0 <4.0.0');
  });

  test('the tarball ships no source maps or sourceMappingURL comments', () => {
    const files = walkFiles(path.join(extractDir, 'package'));
    expect(files.filter((file) => file.endsWith('.map'))).toEqual([]);
    const textFiles = files.filter((file) => file.endsWith('.d.ts') || /\.(?:js|mjs|cjs|css)$/.test(file));
    expect(textFiles.length).toBeGreaterThan(0);
    const offenders = textFiles
      .filter((file) => fs.readFileSync(file, 'utf8').includes('sourceMappingURL'))
      .map((file) => path.relative(extractDir, file));
    expect(offenders).toEqual([]);
  });

  test('the host entry reaches the active fiber state (state === 2)', () => {
    expect(fiber.state).toBe(2);
  });

  test('the dshSkillManager Remote service is mounted and every RPC endpoint is claimed', async () => {
    const rpc = ctx.get('dshSkillManager');
    expect(rpc).toBeTruthy();
    const claims = (endpoint: string) =>
      (gateway as unknown as { claimsEndpoint(endpoint: string): boolean }).claimsEndpoint(endpoint);
    for (const endpoint of RPC_ENDPOINTS) {
      expect(claims(`dshSkillManager/${endpoint}`), `dshSkillManager/${endpoint} must be claimed`).toBe(true);
    }
    expect(claims('dshSkillManager/nonexistent')).toBe(false);

    const skillsRes = await rpc.listSkills({ workspacePath: null }, new AbortController().signal);
    expect(skillsRes.skills.some((s: any) => s.name === 'sample-skill')).toBe(true);
  });

  test('MCP RPC requires an owner connection even when the gateway permits a guest', async () => {
    const invoke = (method: string, args: Record<string, unknown>, kind: string, interactions: 'answer' | 'none') =>
      gateway.invoke({
        namespace: 'dshSkillManager',
        method,
        args,
        peer: {
          id: 'test-peer' as Parameters<TypertGatewayService['invoke']>[0]['peer']['id'],
          ctx,
          principal: { kind } as Parameters<TypertGatewayService['invoke']>[0]['peer']['principal'],
          interactions,
          signal: new AbortController().signal,
          dispose: async () => undefined,
        },
      });

    const cases = [
      ...['listMcp', 'refreshMcp', 'probeMcp', 'probeAllMcp'].map((endpoint) => [endpoint, { payload: {} }] as const),
      ...['listMcp', 'refreshMcp', 'probeMcp', 'probeAllMcp', 'probeMcpDraft', 'upsertMcp'].map(
        (endpoint) => ['call', { endpoint, payload: {} }] as const,
      ),
      ...['listMarketSkills', 'listMarketSkillsPage', 'installMarketSkill', 'listMarketRepositories', 'addMarketRepository', 'removeMarketRepository'].map(
        (endpoint) => ['call', { endpoint, payload: {} }] as const,
      ),
    ];
    for (const [method, args] of cases) {
      await expect(invoke(method, args, 'guest', 'answer')).rejects.toMatchObject({
        code: 'skill-manager/unauthorized',
      });
      await expect(invoke(method, args, 'owner', 'none')).rejects.toMatchObject({
        code: 'skill-manager/unauthorized',
      });
    }
    await expect(invoke('listMcp', { payload: {} }, 'owner', 'answer')).resolves.toMatchObject({ servers: [] });
    await expect(invoke('call', { endpoint: 'refreshMcp', payload: {} }, 'owner', 'answer'))
      .resolves.toMatchObject({ servers: [] });
    await expect(invoke('probeAllMcp', { payload: {} }, 'owner', 'answer')).resolves.toMatchObject({ results: {} });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      Response.json([
        {
          repo: 'demo/dsh-skill-pack',
          description: 'Verified DSH skill',
          stars: 120,
          default_branch: 'main',
          verified: 'yes',
          skill_files: ['skills/demo-skill/SKILL.md'],
        },
      ])) as typeof fetch;
    try {
      await expect(invoke('call', { endpoint: 'listMarketSkills', payload: {} }, 'owner', 'answer')).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ source: 'awesome-dsh-skills', name: 'demo-skill', repository: 'demo/dsh-skill-pack' }),
        ]),
      );
      await expect(
        invoke('call', { endpoint: 'listMarketSkillsPage', payload: { page: 1, pageSize: 20 } }, 'owner', 'answer'),
      ).resolves.toMatchObject({
        total: 1,
        page: 1,
        pageSize: 20,
        totalPages: 1,
        items: [expect.objectContaining({ source: 'awesome-dsh-skills', name: 'demo-skill' })],
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
    await expect(invoke('call', { endpoint: 'listMarketRepositories', payload: {} }, 'owner', 'answer'))
      .resolves.toEqual([]);
    await expect(ctx.get('dshSkillManager').listMcp({}, new AbortController().signal))
      .rejects.toMatchObject({ code: 'skill-manager/unauthorized' });
  });

  test('does not register any slash commands', () => {
    expect(registeredCommands).toHaveLength(0);
  });
});

function packTarball(): string {
  const destination = path.join(installRoot, 'pack');
  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(destination, { recursive: true });
  const result = spawnSync(`npm pack --json --pack-destination "${destination.replaceAll('\\', '/')}"`, {
    cwd: root,
    shell: true,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`npm pack failed:\n${result.stderr || result.stdout || ''}`);
  }
  const start = result.stdout.indexOf('[');
  const end = result.stdout.lastIndexOf(']');
  const packed = JSON.parse(result.stdout.slice(start, end + 1));
  const filename = packed[0]?.filename;
  if (!filename) throw new Error(`npm pack produced no tarball:\n${result.stdout}`);
  return path.isAbsolute(filename) ? filename : path.join(destination, filename);
}

function extractTarball(file: string): void {
  const result = spawnSync('tar', ['-xzf', file, '-C', extractDir], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`tar extract failed:\n${result.stderr || result.stdout || ''}`);
  }
}

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkFiles(full));
    else results.push(full);
  }
  return results;
}
