import type { McpFailureKind, McpServerUpsertInput, McpTransport } from './types.js';

/** Matches `@deepseek-ai/dsh-mcp-client`'s `SERVER_NAME_PATTERN`. */
export const MCP_SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

const SECRET_KEY_PATTERN = /(?:authorization|token|secret|api[-_]?key|password|passwd|cookie|credential|bearer|private)/i;
const CREDENTIAL_TEMPLATE_PATTERN = /\$\{credential:[^}]+\}/;

export function isValidMcpServerName(name: string): boolean {
  return MCP_SERVER_NAME_PATTERN.test(name);
}

/**
 * Redact sensitive header/env values while keeping `${credential:...}` templates
 * and non-sensitive values readable for inspection.
 */
export function redactSensitiveRecord(record: Record<string, string> | undefined): Record<string, string> {
  if (!record || typeof record !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(record)) {
    const value = typeof rawValue === 'string' ? rawValue : String(rawValue ?? '');
    if (!value) {
      out[key] = '';
      continue;
    }
    if (CREDENTIAL_TEMPLATE_PATTERN.test(value)) {
      out[key] = value;
      continue;
    }
    if (SECRET_KEY_PATTERN.test(key)) {
      out[key] = '••••••••';
      continue;
    }
    out[key] = value;
  }
  return out;
}

/** Format a compact endpoint preview string for the server card. */
export function formatMcpEndpoint(entry: {
  transport: McpTransport;
  url?: string;
  command?: string;
  args?: string[];
}): string {
  if (entry.transport === 'streamable-http') {
    return (entry.url ?? '').trim() || '(unset URL)';
  }
  const cmd = (entry.command ?? '').trim();
  const args = Array.isArray(entry.args) ? entry.args.filter(Boolean) : [];
  if (!cmd) return '(unset command)';
  return args.length > 0 ? `${cmd} ${args.join(' ')}` : cmd;
}

/**
 * Classify an MCP connection or probe error message into a structured failure kind
 * for clear UI guidance (inspired by ZCode `McpFailurePresentation`).
 */
export function classifyMcpFailure(message: string | undefined, reason?: string): McpFailureKind {
  if (reason === 'cleanup' || reason === 'unclosed-generation') return 'cleanup';
  const text = (message ?? '').toLowerCase();
  if (!text) return 'unknown';
  if (/abort|timed?\s*out|timeout|etimedout/.test(text)) return 'timeout';
  if (/econnrefused|econnreset|enotfound|ehostunreach|fetch failed|network|socket hang up|connect error/.test(text)) {
    return 'connection-refused';
  }
  if (/\b401\b|\b403\b|unauthorized|forbidden|invalid.?token|auth|credential/.test(text)) {
    return 'auth';
  }
  if (/enoent|not recognized|cannot find|spawn .* enoent|command not found/.test(text)) {
    return 'command-not-found';
  }
  if (/\b404\b|not found/.test(text)) {
    return 'not-found';
  }
  if (/json-?rpc|invalid json|content-type|protocol|initialize|unexpected token|parse/.test(text)) {
    return 'protocol';
  }
  return 'unknown';
}

export interface NormalizedMcpManagedEntry {
  transport: McpTransport;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
  url: string;
  headers: Record<string, string>;
  enabled: boolean;
  startupTimeoutMs: number;
  toolCallTimeoutMs?: number;
  reconnect: {
    enabled: boolean;
  };
}

/**
 * Validate and normalize an MCP server form payload for `@deepseek-ai/dsh-mcp-manager`.
 * Strictly enforces DSH's cross-transport field rules so writes are never rejected unexpectedly.
 */
export function validateAndNormalizeMcpInput(
  input: McpServerUpsertInput,
  existing?: { env?: Record<string, string>; headers?: Record<string, string> },
): { name: string; entry: NormalizedMcpManagedEntry } {
  const name = (input.name ?? '').trim();
  if (!isValidMcpServerName(name)) {
    throw new Error(
      `Invalid MCP server name "${name}": use 1-32 characters of letters, digits, "_" or "-" (e.g. github, local-docs).`,
    );
  }
  const transport: McpTransport = input.transport === 'stdio' ? 'stdio' : 'streamable-http';
  const enabled = input.enabled !== false;
  const startupTimeoutMs = clampPositiveInt(input.startupTimeoutMs, 30_000, 1_000, 300_000);
  const toolCallTimeoutMs =
    typeof input.toolCallTimeoutMs === 'number' && Number.isFinite(input.toolCallTimeoutMs) && input.toolCallTimeoutMs >= 1_000
      ? Math.min(600_000, Math.round(input.toolCallTimeoutMs))
      : undefined;
  const reconnectEnabled = input.reconnectEnabled !== false;

  if (transport === 'stdio') {
    const command = (input.command ?? '').trim();
    if (!command) {
      throw new Error('Stdio MCP server requires a non-empty command (e.g. npx, uvx, node, python).');
    }
    const args = Array.isArray(input.args)
      ? input.args.map((a) => String(a)).filter((a) => a.length > 0)
      : [];
    const env = mergeMaskedRecord(input.env, existing?.env);
    const cwd = (input.cwd ?? '').trim();
    return {
      name,
      entry: {
        transport: 'stdio',
        command,
        args,
        env,
        cwd,
        url: '',
        headers: {},
        enabled,
        startupTimeoutMs,
        ...(toolCallTimeoutMs !== undefined ? { toolCallTimeoutMs } : {}),
        reconnect: { enabled: reconnectEnabled },
      },
    };
  }

  const url = (input.url ?? '').trim();
  if (!url) {
    throw new Error('Streamable HTTP MCP server requires an endpoint URL (e.g. https://.../mcp).');
  }
  if (!CREDENTIAL_TEMPLATE_PATTERN.test(url)) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`Invalid MCP endpoint URL "${url}".`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Unsupported URL protocol "${parsed.protocol}": use http:// or https://.`);
    }
  }
  const headers = mergeMaskedRecord(input.headers, existing?.headers);
  return {
    name,
    entry: {
      transport: 'streamable-http',
      command: '',
      args: [],
      env: {},
      cwd: '',
      url,
      headers,
      enabled,
      startupTimeoutMs,
      ...(toolCallTimeoutMs !== undefined ? { toolCallTimeoutMs } : {}),
      reconnect: { enabled: reconnectEnabled },
    },
  };
}

function clampPositiveInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/** Preserve existing unredacted secrets when UI submits back the `••••••••` placeholder. */
function mergeMaskedRecord(
  incoming: Record<string, string> | undefined,
  existing: Record<string, string> | undefined,
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!incoming || typeof incoming !== 'object') return result;
  for (const [rawKey, rawVal] of Object.entries(incoming)) {
    const key = rawKey.trim();
    if (!key) continue;
    const val = typeof rawVal === 'string' ? rawVal : String(rawVal ?? '');
    if (val === '••••••••' && existing && typeof existing[key] === 'string') {
      result[key] = existing[key];
    } else {
      result[key] = val;
    }
  }
  return result;
}

/**
 * Parse standard Claude Desktop / Cursor / ZCode MCP JSON snippets:
 * `{ "mcpServers": { "name": { "command": "...", "args": [...], "url": "..." } } }`
 * or direct `{ "name": { ... } }`.
 */
export function parseMcpImportJson(rawText: string): McpServerUpsertInput[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new Error(`Invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON must be an object containing "mcpServers" or server entries.');
  }
  const root = parsed as Record<string, unknown>;
  const mapSource =
    root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)
      ? (root.mcpServers as Record<string, unknown>)
      : root.servers && typeof root.servers === 'object' && !Array.isArray(root.servers)
        ? (root.servers as Record<string, unknown>)
        : root;

  const items: McpServerUpsertInput[] = [];
  for (const [rawName, rawEntry] of Object.entries(mapSource)) {
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue;
    const obj = rawEntry as Record<string, unknown>;
    const sanitizedName = rawName.trim().replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 32);
    if (!isValidMcpServerName(sanitizedName)) {
      throw new Error(`Cannot import server "${rawName}": name must match [A-Za-z0-9_-]{1,32}.`);
    }
    const rawTransport = String(obj.transport ?? obj.type ?? '').toLowerCase();
    const hasUrl = typeof obj.url === 'string' && obj.url.trim().length > 0;
    const hasCommand = typeof obj.command === 'string' && obj.command.trim().length > 0;
    const transport: McpTransport =
      rawTransport === 'stdio' || (!hasUrl && hasCommand) ? 'stdio' : 'streamable-http';

    items.push({
      name: sanitizedName,
      transport,
      enabled: obj.disabled === true ? false : obj.enabled !== false,
      ...(transport === 'stdio'
        ? {
            command: typeof obj.command === 'string' ? obj.command : '',
            args: Array.isArray(obj.args) ? obj.args.map((x) => String(x)) : [],
            env: toStringRecord(obj.env),
            cwd: typeof obj.cwd === 'string' ? obj.cwd : '',
          }
        : {
            url: typeof obj.url === 'string' ? obj.url : '',
            headers: toStringRecord(obj.headers),
          }),
    });
  }
  if (items.length === 0) {
    throw new Error('No valid MCP server definitions found in JSON.');
  }
  return items;
}

function toStringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k.trim()) out[k.trim()] = typeof v === 'string' ? v : String(v ?? '');
  }
  return out;
}
