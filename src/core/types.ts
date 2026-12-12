import type { MarketRepository } from './market.js';

export type SkillSourceBucket =
  | 'project-dsh'
  | 'project-agents'
  | 'user-dsh'
  | 'user-agents'
  | 'custom'
  | 'bundled'
  | 'runtime'
  | (string & {});

export type SkillScopeGroup = 'workspace' | 'user' | 'builtin';

export type WorkspaceOverrideState = 'inherit' | 'enabled' | 'disabled';

export interface SkillInvocationInfo {
  modelInvocable: boolean;
  userInvocable: boolean;
}

export interface WorkspaceEntry {
  id: string;
  title: string;
  path: string;
  canonicalKey: string;
  origin: 'registry' | 'custom' | 'default';
  exists: boolean;
  sessionCount: number;
  overrideCount: number;
  projectSkillCount: number;
}

export interface SkillListItem {
  /** Stable key used for enable/disable policy across global & workspace scopes. */
  key: string;
  name: string;
  description: string;
  whenToUse?: string;
  source: SkillSourceBucket;
  group: SkillScopeGroup;
  provider: string;
  invocation: SkillInvocationInfo;
  /** File path of SKILL.md or flat .md (resolved realpath when symlinked). */
  path?: string;
  /** Logical directory or file entry path inside the skill root (un-resolved when symlinked). */
  entryPath?: string;
  /** Base directory for relative resources. */
  baseDir?: string;
  /** True when the skill entry inside its root is a symlink or Windows junction. */
  isSymlink: boolean;
  symlinkTarget?: string;
  /** Flat .md file vs directory bundle containing SKILL.md. */
  format: 'directory' | 'file' | 'virtual';
  /** Whether the user can safely uninstall (remove from disk) this skill. */
  removable: boolean;
  /** Effective enabled state in the currently queried scope (global or selected workspace). */
  enabled: boolean;
  /** Global default enabled state (ignoring workspace override). */
  globalEnabled: boolean;
  /** Workspace-specific override state when viewing a workspace (`inherit` in global view). */
  workspaceOverride: WorkspaceOverrideState;
  /** True if another higher-precedence skill shares the same `name` in this view. */
  shadowed: boolean;
  shadowedBy?: string;
  /** True if this skill comes from the selected workspace's project directories. */
  isProjectLocal: boolean;
  /** Approximate byte size of SKILL.md when on disk. */
  sizeBytes?: number;
}

export interface SkillDiagnosticItem {
  path: string;
  source: SkillSourceBucket;
  code: 'missing-frontmatter' | 'invalid-yaml' | 'missing-fields' | 'invalid-name' | 'invalid-invocation' | 'read-error';
  message: string;
}

export interface SkillDetailPayload {
  key: string;
  name: string;
  description: string;
  whenToUse?: string;
  source: SkillSourceBucket;
  provider: string;
  path?: string;
  entryPath?: string;
  baseDir?: string;
  isSymlink: boolean;
  symlinkTarget?: string;
  invocation: SkillInvocationInfo;
  content: string;
  files: string[];
  removable: boolean;
  enabled: boolean;
  globalEnabled: boolean;
  workspaceOverride: WorkspaceOverrideState;
}

export interface SkillCatalogResponse {
  /** Selected workspace path, or `null` when viewing global defaults. */
  workspacePath: string | null;
  workspaceTitle: string | null;
  workspaceCanonicalKey: string | null;
  workspaces: WorkspaceEntry[];
  skills: SkillListItem[];
  diagnostics: SkillDiagnosticItem[];
  summary: {
    total: number;
    enabled: number;
    disabled: number;
    workspaceSkills: number;
    userSkills: number;
    builtinSkills: number;
    overrideCount: number;
    diagnosticCount: number;
  };
  roots: {
    dshSkillsDir: string;
    agentsSkillsDir: string;
    projectDshSkillsDir?: string;
    projectAgentsSkillsDir?: string;
  };
  canOpenNativePath: boolean;
}

export interface WorkspacePolicyRecord {
  title?: string;
  path: string;
  overrides: Record<string, 'enabled' | 'disabled'>;
}

export interface SkillManagerState {
  version: 1;
  globalDisabled: Record<string, true>;
  workspaces: Record<string, WorkspacePolicyRecord>;
  customWorkspaces: Array<{ path: string; title?: string }>;
  marketRepositories: MarketRepository[];
}

export interface CreateSkillInput {
  name: string;
  description: string;
  whenToUse?: string;
  content: string;
  target: 'user' | 'workspace';
  workspacePath?: string;
  modelInvocable?: boolean;
  userInvocable?: boolean;
}

/* ── MCP Management Types ─────────────────────────────────────────────────── */

export type McpTransport = 'stdio' | 'streamable-http';

export type McpServerOrigin = 'managed' | 'profile-client' | 'plugin';

export type McpStatusKind =
  | 'unknown'
  | 'connected'
  | 'connecting'
  | 'reconnecting'
  | 'waiting-credentials'
  | 'disabled'
  | 'failed'
  | 'closed';

export type McpFailureKind =
  | 'timeout'
  | 'connection-refused'
  | 'auth'
  | 'not-found'
  | 'command-not-found'
  | 'protocol'
  | 'cleanup'
  | 'unknown';

export interface McpRuntimeStatusView {
  state: McpStatusKind;
  connectedAt?: number;
  attempt?: number;
  maxAttempts?: number;
  nextRetryAtMs?: number;
  reason?: string;
  lastError?: string;
  failureKind?: McpFailureKind;
}

export interface McpProbeSummary {
  ok: boolean;
  stage?: 'connect' | 'list';
  serverInfo?: { name: string; version: string };
  toolNames: string[];
  truncated: boolean;
  durationMs: number;
  message?: string;
  failureKind?: McpFailureKind;
  closeConfirmed: boolean;
  cleanupError?: string;
  probedAt: number;
  method: 'mcp-manager' | 'mcp-client' | 'direct-rpc';
}

export interface McpServerItem {
  /** Unique identifier across managed, profile-client, and plugin entries. */
  id: string;
  /** Server namespace (`serverName` / tool prefix `mcp__<name>__*`). */
  name: string;
  /** Profile loader entry id for standalone `dsh-mcp-client` rows. */
  entryId?: string;
  origin: McpServerOrigin;
  transport: McpTransport;
  enabled: boolean;
  editable: boolean;
  toggleable: boolean;
  removable: boolean;
  restartable: boolean;
  /** Endpoint summary (URL or command + args). */
  endpoint: string;
  command: string;
  args: string[];
  envKeys: string[];
  /** Masked env entries for safe UI editing (non-secret values preserved, secrets masked). */
  env: Record<string, string>;
  cwd: string;
  url: string;
  headerKeys: string[];
  headers: Record<string, string>;
  startupTimeoutMs: number;
  toolCallTimeoutMs?: number;
  reconnectEnabled: boolean;
  status: McpRuntimeStatusView;
  liveTools: string[];
  lastProbe?: McpProbeSummary;
}

export interface McpServerUpsertInput {
  name: string;
  transport: McpTransport;
  enabled?: boolean;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  startupTimeoutMs?: number;
  toolCallTimeoutMs?: number;
  reconnectEnabled?: boolean;
}

export interface McpCatalogResponse {
  servers: McpServerItem[];
  summary: {
    total: number;
    connected: number;
    disabled: number;
    attention: number;
    totalTools: number;
  };
  capabilities: {
    hasMcpManager: boolean;
    canMutateManaged: boolean;
    canMutateProfile: boolean;
  };
}
