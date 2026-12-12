import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { probeMcpDirect } from '../src/host/mcp-probe.js';
import { McpManagerBridgeService, transformStandalonePatchYaml } from '../src/host/mcp-manager.js';

describe('live MCP connectivity probe (HTTP JSON, HTTP SSE, 401 auth, and Stdio child process)', () => {
  let server: http.Server;
  let baseUrl: string;
  let tmpDir: string;
  let stdioScript: string;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsm-mcp-probe-'));
    stdioScript = path.join(tmpDir, 'mock-stdio-mcp.mjs');
    await fs.writeFile(
      stdioScript,
      `
import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'mock-stdio', version: '1.0.0' },
      },
    }) + '\\n');
  } else if (msg.method === 'tools/list') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        tools: [
          { name: 'echo', description: 'Echo text' },
          { name: 'ping', description: 'Ping pong' },
        ],
      },
    }) + '\\n');
  }
});
`,
      'utf8',
    );

    server = http.createServer((req, res) => {
      const url = req.url ?? '/';
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        if (url === '/unauth') {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized token' }));
          return;
        }
        const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        if (body.method === 'notifications/initialized') {
          res.writeHead(202);
          res.end();
          return;
        }

        const sendPayload = (payload: unknown) => {
          if (url === '/sse') {
            res.writeHead(200, {
              'content-type': 'text/event-stream',
              'mcp-session-id': 'sess-sse-1',
            });
            res.end(`event: message\ndata: ${JSON.stringify(payload)}\n\n`);
          } else {
            res.writeHead(200, {
              'content-type': 'application/json',
              'mcp-session-id': 'sess-json-1',
            });
            res.end(JSON.stringify(payload));
          }
        };

        if (body.method === 'initialize') {
          sendPayload({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              protocolVersion: '2025-03-26',
              capabilities: { tools: {} },
              serverInfo: { name: 'mock-http', version: '2.0.0' },
            },
          });
          return;
        }

        if (body.method === 'tools/list') {
          const cursor = body.params?.cursor;
          if (!cursor) {
            sendPayload({
              jsonrpc: '2.0',
              id: body.id,
              result: {
                tools: [{ name: 'search_docs' }, { name: 'read_page' }],
                nextCursor: 'page-2',
              },
            });
          } else {
            sendPayload({
              jsonrpc: '2.0',
              id: body.id,
              result: {
                tools: [{ name: 'write_note' }],
              },
            });
          }
          return;
        }

        res.writeHead(404);
        res.end();
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  test('probes Streamable HTTP JSON server with paginated tools/list', async () => {
    const res = await probeMcpDirect(
      {
        serverName: 'mock-http',
        transport: 'streamable-http',
        url: `${baseUrl}/mcp`,
      },
      { timeoutMs: 5000 },
    );

    expect(res.ok).toBe(true);
    expect(res.toolNames).toEqual(['search_docs', 'read_page', 'write_note']);
    expect(res.durationMs).toBeGreaterThanOrEqual(0);
  });

  test('probes Streamable HTTP SSE (text/event-stream) server cleanly', async () => {
    const res = await probeMcpDirect(
      {
        serverName: 'mock-sse',
        transport: 'streamable-http',
        url: `${baseUrl}/sse`,
      },
      { timeoutMs: 5000 },
    );

    expect(res.ok).toBe(true);
    expect(res.toolNames).toHaveLength(3);
    expect(res.toolNames).toContain('write_note');
  });

  test('reports auth failure category for HTTP 401 server', async () => {
    const res = await probeMcpDirect(
      {
        serverName: 'mock-unauth',
        transport: 'streamable-http',
        url: `${baseUrl}/unauth`,
      },
      { timeoutMs: 5000 },
    );

    expect(res.ok).toBe(false);
    expect(res.stage).toBe('connect');
    expect(res.failureKind).toBe('auth');
    expect(res.message).toContain('401');
  });

  test('probes live Stdio child-process MCP server and returns discovered tools', async () => {
    const res = await probeMcpDirect(
      {
        serverName: 'mock-stdio',
        transport: 'stdio',
        command: process.execPath,
        args: [stdioScript],
      },
      { timeoutMs: 5000 },
    );

    expect(res.ok).toBe(true);
    expect(res.toolNames).toEqual(['echo', 'ping']);
  });
});

describe('McpManagerBridgeService unified managed + standalone YAML management', () => {
  test('transformStandalonePatchYaml preserves user comments and !!js expressions when toggling or removing', () => {
    const rawPatch = `# User custom DSH desktop patch
- id: llm-default
  config:
    baseUrl: !!js process.env.MY_URL
- insert:
    - id: magpie-mcp-magpie
      name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: magpie
        transport: streamable-http
        url: http://127.0.0.1:3425/mcp/magpie/hub/dsh
`;

    const disabled = transformStandalonePatchYaml(rawPatch, 'magpie-mcp-magpie', 'toggle', false);
    expect(disabled).toContain('# User custom DSH desktop patch');
    expect(disabled).toContain('!!js');
    expect(disabled).toContain('disabled: true');

    const reenabled = transformStandalonePatchYaml(disabled, 'magpie-mcp-magpie', 'toggle', true);
    expect(reenabled).not.toContain('disabled: true');
    expect(reenabled).toContain('magpie-mcp-magpie');

    // Trailing top-level disabled override (e.g. from plugin manager) is also cleaned when re-enabling
    const withTrailingOverride = `${reenabled}- id: magpie-mcp-magpie\n  disabled: true\n`;
    const cleanedOverride = transformStandalonePatchYaml(withTrailingOverride, 'magpie-mcp-magpie', 'toggle', true);
    expect(cleanedOverride).not.toContain('disabled: true');
    expect(cleanedOverride).toContain('magpie-mcp-magpie');

    const removed = transformStandalonePatchYaml(reenabled, 'magpie-mcp-magpie', 'remove');
    expect(removed).not.toContain('magpie-mcp-magpie');
    expect(removed).toContain('llm-default');
    expect(removed).toContain('!!js');
  });

  test('unifies managed mcp-manager servers and standalone dsh-mcp-client entries, supports CRUD & toggle', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsm-mcp-bridge-'));
    const patchPath = path.join(tmpDir, 'cordis.patch.yml');
    await fs.writeFile(
      patchPath,
      `- insert:
    - id: magpie-mcp-magpie
      name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: magpie
        transport: streamable-http
        url: http://127.0.0.1:3425/mcp/magpie/hub/dsh
`,
      'utf8',
    );

    const managedServers: Record<string, any> = {
      docs: {
        enabled: true,
        transport: 'streamable-http',
        url: 'https://docs.example.com/mcp',
        headers: { Authorization: 'Bearer top-secret' },
      },
    };

    const fakeCtx = {
      mcpManager: {
        config: { servers: managedServers },
        list() {
          return Object.entries(managedServers).map(([name, cfg]) => ({
            name,
            origin: 'managed',
            config: { ...cfg, transport: cfg.transport },
            status: cfg.enabled === false ? { state: 'disabled' } : { state: 'connected' },
          }));
        },
        async restart() {
          return undefined;
        },
      },
      settings: {
        async mutate(_entryId: string, ops: Array<{ op: string; path: string[]; value?: unknown }>) {
          for (const op of ops) {
            if (op.op === 'set' && op.path[0] === 'servers' && op.path.length === 2) {
              managedServers[op.path[1]] = op.value;
            } else if (op.op === 'set' && op.path[0] === 'servers' && op.path.length === 3) {
              managedServers[op.path[1]] = { ...managedServers[op.path[1]], [op.path[2]]: op.value };
            } else if (op.op === 'unset' && op.path[0] === 'servers' && op.path.length === 2) {
              delete managedServers[op.path[1]];
            }
          }
        },
      },
      profileContext: {
        patchPath,
        profileName: 'test-profile',
      },
      tools: {
        definitions() {
          return [
            { name: 'mcp__magpie__memory_search' },
            { name: 'mcp__docs__search' },
          ];
        },
      },
      root: {
        loader: {
          entries() {
            return [
              { options: { id: 'mcp-manager', name: '@deepseek-ai/dsh-mcp-manager' } },
              {
                options: {
                  id: 'magpie-mcp-magpie',
                  name: '@deepseek-ai/dsh-mcp-client',
                  config: {
                    serverName: 'magpie',
                    transport: 'streamable-http',
                    url: 'http://127.0.0.1:3425/mcp/magpie/hub/dsh',
                  },
                },
                disabled: false,
                fiber: { state: 2 },
              },
            ];
          },
        },
      },
      get(name: string) {
        return (fakeCtx as any)[name];
      },
    };

    try {
      const bridge = new McpManagerBridgeService(fakeCtx);
      const catalog = await bridge.listServers();

      expect(catalog.servers.map((s) => s.name).sort()).toEqual(['docs', 'magpie']);
      const docs = catalog.servers.find((s) => s.name === 'docs')!;
      const magpie = catalog.servers.find((s) => s.name === 'magpie')!;

      expect(docs.origin).toBe('managed');
      expect(docs.headers.Authorization).not.toContain('top-secret');
      expect(docs.liveTools).toEqual(['search']);
      expect(magpie.origin).toBe('profile-client');
      expect(magpie.liveTools).toEqual(['memory_search']);

      // Upsert a new managed server
      const afterAdd = await bridge.upsertServer({
        name: 'local_fs',
        transport: 'stdio',
        command: 'node',
        args: ['fs-server.js'],
      });
      expect(afterAdd.servers.some((s) => s.name === 'local_fs')).toBe(true);

      // Toggle standalone magpie off and back on -> updates cordis.patch.yml atomically and returns updated state
      const afterDisable = await bridge.toggleServer(magpie.id, false);
      const patchAfterDisable = await fs.readFile(patchPath, 'utf8');
      expect(patchAfterDisable).toContain('disabled: true');
      expect(afterDisable.servers.find((s) => s.id === magpie.id)?.enabled).toBe(false);

      const afterEnable = await bridge.toggleServer(magpie.id, true);
      const patchAfterEnable = await fs.readFile(patchPath, 'utf8');
      expect(patchAfterEnable).not.toContain('disabled: true');
      expect(afterEnable.servers.find((s) => s.id === magpie.id)?.enabled).toBe(true);

      // Uninstall managed local_fs
      const afterDel = await bridge.uninstallServer('managed:local_fs');
      expect(afterDel.servers.some((s) => s.name === 'local_fs')).toBe(false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('reconciles standalone toggle via hmr.runExclusive + hmr.reconcileProfile and reads moduleNamespace status', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsm-mcp-hmr-'));
    const patchPath = path.join(tmpDir, 'cordis.patch.yml');
    await fs.writeFile(
      patchPath,
      `- insert:
    - id: magpie-mcp-magpie
      name: "@deepseek-ai/dsh-mcp-client"
      disabled: true
      config:
        serverName: magpie
        transport: streamable-http
        url: http://127.0.0.1:3425/mcp/magpie/hub/dsh
`,
      'utf8',
    );

    let loaderDisabled = true;
    let inExclusive = false;
    const reconcileCalls: string[][] = [];

    const loaderEntry = {
      options: {
        id: 'magpie-mcp-magpie',
        name: '@deepseek-ai/dsh-mcp-client',
        get disabled() {
          return loaderDisabled;
        },
        config: {
          serverName: 'magpie',
          transport: 'streamable-http',
          url: 'http://127.0.0.1:3425/mcp/magpie/hub/dsh',
        },
      },
      get disabled() {
        return loaderDisabled;
      },
      fiber: { state: 2 },
      moduleNamespace: {
        connectionStatusOf() {
          return {
            current: () =>
              loaderDisabled
                ? { state: 'closed' }
                : { state: 'connected', toolCount: 3, connectedAt: 1700000000000 },
          };
        },
      },
    };

    const fakeCtx: any = {
      profileContext: { patchPath },
      hmr: {
        async runExclusive<T>(op: () => Promise<T>): Promise<T> {
          inExclusive = true;
          try {
            return await op();
          } finally {
            inExclusive = false;
          }
        },
        async reconcileProfile(requiredIds: string[] = []) {
          expect(inExclusive).toBe(true);
          reconcileCalls.push(requiredIds);
          const content = await fs.readFile(patchPath, 'utf8');
          loaderDisabled = content.includes('disabled: true');
          return { warnings: [], pending: [] };
        },
      },
      tools: { definitions: () => [] },
      root: {
        loader: { entries: () => [loaderEntry] },
        get(name: string) {
          return fakeCtx[name];
        },
      },
      get(name: string) {
        return fakeCtx[name];
      },
    };

    try {
      const bridge = new McpManagerBridgeService(fakeCtx);
      const before = await bridge.listServers();
      const magpieBefore = before.servers.find((s) => s.id === 'profile:magpie-mcp-magpie')!;
      expect(magpieBefore.enabled).toBe(false);
      expect(magpieBefore.status.state).toBe('disabled');

      // Enabling triggers hmr.reconcileProfile(['magpie-mcp-magpie']) and reads connected status from moduleNamespace
      const afterOn = await bridge.toggleServer('profile:magpie-mcp-magpie', true);
      const magpieOn = afterOn.servers.find((s) => s.id === 'profile:magpie-mcp-magpie')!;
      expect(reconcileCalls).toEqual([['magpie-mcp-magpie']]);
      expect(magpieOn.enabled).toBe(true);
      expect(magpieOn.status.state).toBe('connected');
      expect(magpieOn.liveTools).toEqual([]);
      expect(afterOn.summary.totalTools).toBe(0);

      // Disabling triggers hmr.reconcileProfile([]) and transitions cleanly back to disabled
      const afterOff = await bridge.toggleServer('profile:magpie-mcp-magpie', false);
      const magpieOff = afterOff.servers.find((s) => s.id === 'profile:magpie-mcp-magpie')!;
      expect(reconcileCalls).toEqual([['magpie-mcp-magpie'], []]);
      expect(magpieOff.enabled).toBe(false);
      expect(magpieOff.status.state).toBe('disabled');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('refresh probes standalone HTTP without confusing discovered tools with registered tools', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsm-mcp-autoprobe-'));
    const patchPath = path.join(tmpDir, 'cordis.patch.yml');

    let serverReady = false;
    const mockServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        if (!serverReady) {
          res.writeHead(503);
          res.end('starting');
          return;
        }
        const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        if (body.method === 'notifications/initialized') {
          res.writeHead(202);
          res.end();
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'sess-auto' });
        if (body.method === 'initialize') {
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: {
                protocolVersion: '2025-03-26',
                capabilities: { tools: {} },
                serverInfo: { name: 'magpie', version: '0.1.5895' },
              },
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              tools: [{ name: 'calc__eval' }, { name: 'run_code' }],
            },
          }),
        );
      });
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = mockServer.address() as AddressInfo;
    const mcpUrl = `http://127.0.0.1:${addr.port}/mcp`;

    await fs.writeFile(
      patchPath,
      `- insert:
    - id: magpie-mcp-magpie
      name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: magpie
        transport: streamable-http
        url: ${mcpUrl}
`,
      'utf8',
    );

    let runtimeState: 'connected' | 'failed' = 'failed';
    let registeredToolNames: string[] = [];
    let exposeRuntimeStatus = false;
    const loaderEntry = {
      options: {
        id: 'magpie-mcp-magpie',
        name: '@deepseek-ai/dsh-mcp-client',
        config: {
          serverName: 'magpie',
          transport: 'streamable-http',
          url: mcpUrl,
        },
      },
      disabled: false,
      fiber: { state: 2 },
      get moduleNamespace() {
        return exposeRuntimeStatus
          ? {
              connectionStatusOf: () => ({
                current: () => ({ state: runtimeState, attempt: 0 }),
              }),
            }
          : {};
      },
    };

    const fakeCtx: any = {
      profileContext: { patchPath },
      tools: { definitions: () => registeredToolNames.map((name) => ({ name })) },
      root: {
        loader: { entries: () => [loaderEntry] },
        get(name: string) {
          return fakeCtx[name];
        },
      },
      get(name: string) {
        return fakeCtx[name];
      },
    };

    try {
      const bridge = new McpManagerBridgeService(fakeCtx);
      const catalog = await bridge.listServers();
      const magpie = catalog.servers.find((s) => s.id === 'profile:magpie-mcp-magpie')!;
      expect(magpie.enabled).toBe(true);
      expect(magpie.status.state).toBe('unknown');
      expect(magpie.lastProbe).toBeUndefined();
      expect(catalog.summary.totalTools).toBe(0);

      const unavailable = await bridge.listServers({ refresh: true });
      expect(unavailable.servers[0].status.state).toBe('unknown');
      expect(unavailable.servers[0].lastProbe?.ok).toBe(false);

      serverReady = true;
      exposeRuntimeStatus = true;
      const failed = await bridge.listServers();
      expect(failed.servers[0]).toMatchObject({ status: { state: 'failed' }, lastProbe: { ok: false } });
      const refreshed = await bridge.listServers({ refresh: true });
      const recovered = refreshed.servers.find((s) => s.id === 'profile:magpie-mcp-magpie')!;
      expect(recovered.status.state).toBe('failed');
      expect(recovered.lastProbe?.ok).toBe(true);
      expect(recovered.lastProbe?.toolNames).toHaveLength(2);
      expect(recovered.liveTools).toEqual([]);
      expect(refreshed.summary).toMatchObject({ connected: 0, totalTools: 0 });

      const probed = await bridge.probeServerById('profile:magpie-mcp-magpie', 5000);
      expect(probed.probe.ok).toBe(true);
      expect(probed.catalog.servers[0]).toMatchObject({ status: { state: 'failed' }, liveTools: [] });

      runtimeState = 'connected';
      registeredToolNames = ['mcp__magpie__echo'];
      const registered = await bridge.listServers();
      expect(registered.servers[0]).toMatchObject({ status: { state: 'connected' }, liveTools: ['echo'] });
      expect(registered.summary).toMatchObject({ connected: 1, totalTools: 1 });

      runtimeState = 'failed';
      registeredToolNames = [];
      serverReady = false;
      const disconnected = await bridge.listServers();
      expect(disconnected.servers[0]).toMatchObject({
        status: { state: 'failed' },
        liveTools: [],
        lastProbe: { ok: true },
      });
      expect(disconnected.summary).toMatchObject({ connected: 0, totalTools: 0 });
      const rechecked = await bridge.listServers({ refresh: true });
      expect(rechecked.servers[0]).toMatchObject({ status: { state: 'failed' }, lastProbe: { ok: false } });
    } finally {
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
