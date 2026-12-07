import { spawn } from 'node:child_process';
import { classifyMcpFailure } from '../core/mcp-validate.js';
import type { McpProbeSummary, McpTransport } from '../core/types.js';

export interface DirectProbeConfig {
  serverName: string;
  transport: McpTransport;
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
}

export interface ProbeOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  maxToolNames?: number;
  maxPages?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_TOOL_NAMES = 512;
const DEFAULT_MAX_PAGES = 8;
const MCP_PROTOCOL_VERSION = '2025-03-26';

/** Normalize a `@deepseek-ai/dsh-mcp-client` / `mcpManager.probe()` result into `McpProbeSummary`. */
export function normalizeDshProbeResult(
  raw: any,
  method: 'mcp-manager' | 'mcp-client',
): McpProbeSummary {
  const probedAt = Date.now();
  const durationMs = typeof raw?.durationMs === 'number' ? raw.durationMs : 0;
  const closeConfirmed = raw?.closeConfirmed !== false;
  const cleanupError = typeof raw?.cleanupError === 'string' ? raw.cleanupError : undefined;

  if (raw?.ok === true) {
    return {
      ok: true,
      ...(raw.serverInfo?.name
        ? {
            serverInfo: {
              name: String(raw.serverInfo.name),
              version: String(raw.serverInfo.version ?? ''),
            },
          }
        : {}),
      toolNames: Array.isArray(raw.toolNames) ? raw.toolNames.map((n: unknown) => String(n)) : [],
      truncated: raw.truncated === true,
      durationMs,
      closeConfirmed,
      ...(cleanupError ? { cleanupError } : {}),
      probedAt,
      method,
    };
  }

  const stage = raw?.stage === 'list' ? 'list' : 'connect';
  const message = typeof raw?.message === 'string' && raw.message ? raw.message : 'MCP connectivity probe failed.';
  return {
    ok: false,
    stage,
    toolNames: [],
    truncated: false,
    durationMs,
    message,
    failureKind: classifyMcpFailure(message),
    closeConfirmed,
    ...(cleanupError ? { cleanupError } : {}),
    probedAt,
    method,
  };
}

/**
 * Direct MCP JSON-RPC 2.0 connectivity probe supporting both Streamable HTTP
 * (JSON & SSE responses) and Stdio child-process transports.
 */
export async function probeMcpDirect(
  config: DirectProbeConfig,
  options: ProbeOptions = {},
): Promise<McpProbeSummary> {
  const timeoutMs = Math.max(1_000, Math.min(60_000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS));
  const maxToolNames = options.maxToolNames ?? DEFAULT_MAX_TOOL_NAMES;
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  if (config.transport === 'stdio') {
    return probeStdioDirect(config, timeoutMs, maxToolNames, maxPages, options.signal);
  }
  return probeHttpDirect(config, timeoutMs, maxToolNames, maxPages, options.signal);
}

async function probeHttpDirect(
  config: DirectProbeConfig,
  timeoutMs: number,
  maxToolNames: number,
  maxPages: number,
  externalSignal?: AbortSignal,
): Promise<McpProbeSummary> {
  const startedAt = Date.now();
  const url = (config.url ?? '').trim();
  if (!url) {
    return {
      ok: false,
      stage: 'connect',
      toolNames: [],
      truncated: false,
      durationMs: 0,
      message: 'Streamable HTTP MCP server is missing a URL.',
      failureKind: 'unknown',
      closeConfirmed: true,
      probedAt: Date.now(),
      method: 'direct-rpc',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Probe timed out after ${timeoutMs} ms`)), timeoutMs);
  const onExternalAbort = () => controller.abort(externalSignal?.reason ?? new Error('Probe aborted'));
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  if (externalSignal?.aborted) onExternalAbort();

  let stage: 'connect' | 'list' = 'connect';
  let sessionId: string | undefined;

  try {
    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(config.headers ?? {}),
    };

    const initReq = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'dsh-skill-manager-probe', version: '0.1.0' },
      },
    };

    const initResp = await fetch(url, {
      method: 'POST',
      headers: baseHeaders,
      body: JSON.stringify(initReq),
      signal: controller.signal,
    });

    if (!initResp.ok) {
      const snippet = await safeReadSnippet(initResp);
      throw new Error(
        `HTTP ${initResp.status} ${initResp.statusText}${snippet ? `: ${snippet}` : ''}`.trim(),
      );
    }

    sessionId = initResp.headers.get('mcp-session-id') ?? undefined;
    const initPayload = await readJsonRpcResponse(initResp, 1);
    if (initPayload.error) {
      throw new Error(initPayload.error.message || `MCP initialize error (${initPayload.error.code})`);
    }

    const result = initPayload.result ?? {};
    const serverInfo =
      result?.serverInfo && typeof result.serverInfo.name === 'string'
        ? {
            name: String(result.serverInfo.name),
            version: String(result.serverInfo.version ?? ''),
          }
        : undefined;

    const sessionHeaders: Record<string, string> = {
      ...baseHeaders,
      ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
    };

    // Best-effort initialized notification (some servers ignore or return 202).
    try {
      await fetch(url, {
        method: 'POST',
        headers: sessionHeaders,
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        signal: controller.signal,
      });
    } catch {
      // Continue to tools/list even if notification isn't acknowledged.
    }

    stage = 'list';
    const toolNames: string[] = [];
    let truncated = false;
    const supportsTools = !result?.capabilities || result.capabilities.tools !== undefined;

    if (supportsTools) {
      let cursor: string | undefined;
      for (let page = 0; page < maxPages; page += 1) {
        const listReq = {
          jsonrpc: '2.0',
          id: 2 + page,
          method: 'tools/list',
          ...(cursor ? { params: { cursor } } : {}),
        };
        const listResp = await fetch(url, {
          method: 'POST',
          headers: sessionHeaders,
          body: JSON.stringify(listReq),
          signal: controller.signal,
        });
        if (!listResp.ok) {
          const snippet = await safeReadSnippet(listResp);
          throw new Error(
            `HTTP ${listResp.status} ${listResp.statusText}${snippet ? `: ${snippet}` : ''}`.trim(),
          );
        }
        const listPayload = await readJsonRpcResponse(listResp, 2 + page);
        if (listPayload.error) {
          // Some servers declare empty capabilities and return -32601 Method not found for tools/list.
          if (listPayload.error.code === -32601 && page === 0) break;
          throw new Error(listPayload.error.message || `tools/list failed (${listPayload.error.code})`);
        }
        const tools = Array.isArray(listPayload.result?.tools) ? listPayload.result.tools : [];
        for (const tool of tools) {
          if (toolNames.length >= maxToolNames) {
            truncated = true;
            break;
          }
          if (typeof tool?.name === 'string') toolNames.push(tool.name);
        }
        cursor = typeof listPayload.result?.nextCursor === 'string' ? listPayload.result.nextCursor : undefined;
        if (!cursor || truncated) break;
        if (page === maxPages - 1) truncated = true;
      }
    }

    // Best-effort session DELETE to close cleanly.
    if (sessionId) {
      try {
        await fetch(url, {
          method: 'DELETE',
          headers: { ...baseHeaders, 'Mcp-Session-Id': sessionId },
          signal: AbortSignal.timeout(1500),
        });
      } catch {
        // DELETE is optional per Streamable HTTP spec.
      }
    }

    return {
      ok: true,
      ...(serverInfo ? { serverInfo } : {}),
      toolNames,
      truncated,
      durationMs: Date.now() - startedAt,
      closeConfirmed: true,
      probedAt: Date.now(),
      method: 'direct-rpc',
    };
  } catch (error) {
    const message = formatProbeError(error, controller.signal);
    return {
      ok: false,
      stage,
      toolNames: [],
      truncated: false,
      durationMs: Date.now() - startedAt,
      message,
      failureKind: classifyMcpFailure(message),
      closeConfirmed: true,
      probedAt: Date.now(),
      method: 'direct-rpc',
    };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function probeStdioDirect(
  config: DirectProbeConfig,
  timeoutMs: number,
  maxToolNames: number,
  maxPages: number,
  externalSignal?: AbortSignal,
): Promise<McpProbeSummary> {
  const startedAt = Date.now();
  const command = (config.command ?? '').trim();
  if (!command) {
    return {
      ok: false,
      stage: 'connect',
      toolNames: [],
      truncated: false,
      durationMs: 0,
      message: 'Stdio MCP server is missing a command.',
      failureKind: 'command-not-found',
      closeConfirmed: true,
      probedAt: Date.now(),
      method: 'direct-rpc',
    };
  }

  let stage: 'connect' | 'list' = 'connect';
  let child: ReturnType<typeof spawn> | undefined;
  let stderrTail = '';

  const pending = new Map<number, { resolve: (val: any) => void; reject: (err: Error) => void }>();
  let stdoutBuf = '';
  let childExited = false;
  let exitError: Error | undefined;

  const failAllPending = (err: Error) => {
    for (const entry of pending.values()) entry.reject(err);
    pending.clear();
  };

  try {
    child = spawn(command, config.args ?? [], {
      cwd: config.cwd?.trim() || undefined,
      env: { ...process.env, ...(config.env ?? {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });

    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderrTail = `${stderrTail}${chunk}`.slice(-600);
    });

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdoutBuf += chunk;
      let idx = stdoutBuf.indexOf('\n');
      while (idx >= 0) {
        const line = stdoutBuf.slice(0, idx).trim();
        stdoutBuf = stdoutBuf.slice(idx + 1);
        if (line) {
          try {
            const msg = JSON.parse(line);
            if (typeof msg?.id === 'number' && pending.has(msg.id)) {
              const handler = pending.get(msg.id)!;
              pending.delete(msg.id);
              handler.resolve(msg);
            }
          } catch {
            // Ignore non-JSON log lines on stdout.
          }
        }
        idx = stdoutBuf.indexOf('\n');
      }
    });

    child.once('error', (err) => {
      childExited = true;
      exitError = err;
      failAllPending(err);
    });
    child.once('exit', (code, sig) => {
      childExited = true;
      const detail = stderrTail.trim() ? ` (${stderrTail.trim()})` : '';
      exitError = new Error(
        `MCP process exited unexpectedly (code=${String(code)}, signal=${String(sig)})${detail}`,
      );
      failAllPending(exitError);
    });

    const deadline = startedAt + timeoutMs;
    const sendRpc = (id: number, method: string, params?: Record<string, unknown>): Promise<any> => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return Promise.reject(new Error(`Probe timed out after ${timeoutMs} ms`));
      if (externalSignal?.aborted) return Promise.reject(new Error('Probe aborted'));
      if (childExited) return Promise.reject(exitError ?? new Error('MCP process exited before responding'));

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Probe timed out after ${timeoutMs} ms waiting for ${method}`));
        }, remaining);
        const onAbort = () => {
          clearTimeout(timer);
          pending.delete(id);
          reject(new Error('Probe aborted'));
        };
        externalSignal?.addEventListener('abort', onAbort, { once: true });
        pending.set(id, {
          resolve: (val) => {
            clearTimeout(timer);
            externalSignal?.removeEventListener('abort', onAbort);
            resolve(val);
          },
          reject: (err) => {
            clearTimeout(timer);
            externalSignal?.removeEventListener('abort', onAbort);
            reject(err);
          },
        });
        const payload = `${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`;
        child!.stdin!.write(payload, (writeErr) => {
          if (writeErr) {
            clearTimeout(timer);
            pending.delete(id);
            reject(writeErr);
          }
        });
      });
    };

    const initResp = await sendRpc(1, 'initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'dsh-skill-manager-probe', version: '0.1.0' },
    });
    if (initResp?.error) {
      throw new Error(initResp.error.message || `MCP initialize error (${initResp.error.code})`);
    }
    const result = initResp?.result ?? {};
    const serverInfo =
      result?.serverInfo && typeof result.serverInfo.name === 'string'
        ? { name: String(result.serverInfo.name), version: String(result.serverInfo.version ?? '') }
        : undefined;

    try {
      child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    } catch {
      // Ignore write failures.
    }

    stage = 'list';
    const toolNames: string[] = [];
    let truncated = false;
    const supportsTools = !result?.capabilities || result.capabilities.tools !== undefined;

    if (supportsTools) {
      let cursor: string | undefined;
      for (let page = 0; page < maxPages; page += 1) {
        const listResp = await sendRpc(2 + page, 'tools/list', cursor ? { cursor } : undefined);
        if (listResp?.error) {
          if (listResp.error.code === -32601 && page === 0) break;
          throw new Error(listResp.error.message || `tools/list failed (${listResp.error.code})`);
        }
        const tools = Array.isArray(listResp?.result?.tools) ? listResp.result.tools : [];
        for (const tool of tools) {
          if (toolNames.length >= maxToolNames) {
            truncated = true;
            break;
          }
          if (typeof tool?.name === 'string') toolNames.push(tool.name);
        }
        cursor = typeof listResp?.result?.nextCursor === 'string' ? listResp.result.nextCursor : undefined;
        if (!cursor || truncated) break;
        if (page === maxPages - 1) truncated = true;
      }
    }

    const closeConfirmed = await closeChildProcess(child);
    return {
      ok: true,
      ...(serverInfo ? { serverInfo } : {}),
      toolNames,
      truncated,
      durationMs: Date.now() - startedAt,
      closeConfirmed,
      probedAt: Date.now(),
      method: 'direct-rpc',
    };
  } catch (error) {
    const closeConfirmed = child ? await closeChildProcess(child) : true;
    const rawMsg = error instanceof Error ? error.message : String(error);
    const message = stderrTail.trim() && !rawMsg.includes(stderrTail.trim())
      ? `${rawMsg} (${stderrTail.trim()})`
      : rawMsg;
    return {
      ok: false,
      stage,
      toolNames: [],
      truncated: false,
      durationMs: Date.now() - startedAt,
      message,
      failureKind: classifyMcpFailure(message),
      closeConfirmed,
      probedAt: Date.now(),
      method: 'direct-rpc',
    };
  }
}

async function closeChildProcess(child: ReturnType<typeof spawn>): Promise<boolean> {
  if (child.exitCode !== null || child.killed) return true;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      clearTimeout(giveUpTimer);
      resolve(ok);
    };
    child.once('exit', () => finish(true));
    try {
      child.stdin?.end();
      child.kill('SIGTERM');
    } catch {
      // Ignore signal errors.
    }
    const killTimer = setTimeout(() => {
      if (child.exitCode === null) {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore kill errors.
        }
      }
    }, 1000);
    const giveUpTimer = setTimeout(() => finish(child.exitCode !== null), 2500);
  });
}

async function readJsonRpcResponse(response: Response, expectedId: number): Promise<any> {
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  const bodyText = await response.text();
  if (contentType.includes('text/event-stream')) {
    const events = parseSseJsonPayloads(bodyText);
    const matched = events.find((item) => item?.id === expectedId) ?? events.at(-1);
    if (!matched) {
      throw new Error('SSE response did not contain a JSON-RPC message.');
    }
    return matched;
  }
  try {
    return JSON.parse(bodyText);
  } catch (error) {
    throw new Error(`Invalid JSON-RPC response: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function parseSseJsonPayloads(raw: string): any[] {
  const out: any[] = [];
  const blocks = raw.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim());
    if (dataLines.length === 0) continue;
    const joined = dataLines.join('\n').trim();
    if (!joined || joined === '[DONE]') continue;
    try {
      out.push(JSON.parse(joined));
    } catch {
      // Ignore non-JSON SSE comments/keepalives.
    }
  }
  return out;
}

async function safeReadSnippet(response: Response): Promise<string> {
  try {
    const text = (await response.text()).replace(/\s+/g, ' ').trim();
    return text.length > 180 ? `${text.slice(0, 177)}...` : text;
  } catch {
    return '';
  }
}

function formatProbeError(error: unknown, signal: AbortSignal): string {
  if (signal.aborted && signal.reason instanceof Error) {
    return signal.reason.message;
  }
  if (error instanceof Error) {
    const cause = (error as any).cause;
    if (cause instanceof Error && cause.message && !error.message.includes(cause.message)) {
      return `${error.message}: ${cause.message}`;
    }
    return error.message;
  }
  return String(error);
}
