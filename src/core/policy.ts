import path from 'node:path';
import { sanitizeMarketRepositories } from './market.js';
import type {
  SkillManagerState,
  SkillScopeGroup,
  SkillSourceBucket,
  WorkspaceOverrideState,
} from './types.js';

export const EMPTY_STATE: SkillManagerState = {
  version: 1,
  globalDisabled: {},
  workspaces: {},
  customWorkspaces: [],
  marketRepositories: [],
};

/**
 * Normalize a filesystem path into a stable canonical comparison key.
 * Lowercases on Windows (case-insensitive NTFS) and normalizes separators to `/`.
 */
export function normalizePathKey(rawPath: string, platform: NodeJS.Platform = process.platform): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return '';
  const resolved = platform === 'win32'
    ? path.win32.resolve(trimmed).replaceAll('\\', '/')
    : path.posix.resolve(trimmed);
  const withoutTrailing = resolved.length > 1 && !/^[A-Za-z]:\/$/.test(resolved)
    ? resolved.replace(/\/+$/, '')
    : resolved;
  return platform === 'win32' ? withoutTrailing.toLowerCase() : withoutTrailing;
}

export interface SkillIdentityInput {
  name: string;
  source: string;
  provider?: string;
  /** Logical directory holding the skill (un-resolved `resourceBase.path`). */
  baseDir?: string;
  /** Resolved file path fallback when baseDir is absent. */
  path?: string;
}

/**
 * Compute a deterministic identity key for a skill across DSH's SkillRegistry
 * (`resourceBase.path` + `name`) and direct filesystem discovery.
 *
 * Using `baseDir` (the logical entry directory before symlink resolution) + `name`
 * ensures:
 * 1. Two junctions in different roots pointing to the same target stay distinct.
 * 2. Multiple flat `.md` skills in the same directory stay distinct via `:name`.
 * 3. Virtual / bundled skills without filesystem directories remain uniquely keyed.
 */
export function buildSkillKey(
  input: SkillIdentityInput,
  platform: NodeJS.Platform = process.platform,
): string {
  const name = input.name.trim();
  if (input.baseDir && input.baseDir.trim()) {
    return `fs:${normalizePathKey(input.baseDir, platform)}:${name}`;
  }
  if (input.path && input.path.trim()) {
    return `file:${normalizePathKey(input.path, platform)}:${name}`;
  }
  const provider = (input.provider ?? 'unknown').trim() || 'unknown';
  const source = (input.source ?? 'unknown').trim() || 'unknown';
  return `virtual:${provider}:${source}:${name}`;
}

/** Classify a DSH skill source bucket into UI display groups. */
export function classifySkillGroup(source: SkillSourceBucket): SkillScopeGroup {
  if (source === 'project-dsh' || source === 'project-agents') return 'workspace';
  if (source === 'user-dsh' || source === 'user-agents') return 'user';
  return 'builtin';
}

/** Whether a skill source bucket lives in a user-writable or project-writable skill root. */
export function isRemovableSource(source: SkillSourceBucket): boolean {
  return (
    source === 'project-dsh' ||
    source === 'project-agents' ||
    source === 'user-dsh' ||
    source === 'user-agents'
  );
}

/**
 * Match a runtime `cwd` (and optional git `projectRoot`) against configured workspace policies.
 * Priority: exact `cwd` match -> exact `projectRoot` match -> longest ancestor workspace prefix.
 */
export function resolveWorkspacePolicyKey(
  state: SkillManagerState,
  cwd: string | undefined,
  projectRoot?: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const keys = Object.keys(state.workspaces);
  if (keys.length === 0) return undefined;

  const cwdKey = cwd ? normalizePathKey(cwd, platform) : '';
  if (cwdKey && Object.hasOwn(state.workspaces, cwdKey)) return cwdKey;

  const rootKey = projectRoot ? normalizePathKey(projectRoot, platform) : '';
  if (rootKey && Object.hasOwn(state.workspaces, rootKey)) return rootKey;

  if (!cwdKey) return undefined;

  let bestMatch: string | undefined;
  let bestLen = -1;
  for (const candidate of keys) {
    if (!candidate) continue;
    const prefix = candidate.endsWith('/') ? candidate : `${candidate}/`;
    if (cwdKey === candidate || cwdKey.startsWith(prefix)) {
      if (candidate.length > bestLen) {
        bestLen = candidate.length;
        bestMatch = candidate;
      }
    }
  }
  return bestMatch;
}

export interface EffectiveSkillStatus {
  enabled: boolean;
  globalEnabled: boolean;
  workspaceOverride: WorkspaceOverrideState;
}

/**
 * Resolve effective skill enablement for a given skill key and optional workspace context.
 * Precedence:
 * 1. Explicit workspace override (`enabled` or `disabled`) wins over global default.
 * 2. Otherwise inherits global default (`!globalDisabled[key]`, default enabled = true).
 */
export function resolveSkillStatus(
  state: SkillManagerState,
  skillKey: string,
  workspacePath?: string | null,
  projectRoot?: string,
  platform: NodeJS.Platform = process.platform,
): EffectiveSkillStatus {
  const globalEnabled = state.globalDisabled[skillKey] !== true;
  if (!workspacePath) {
    return {
      enabled: globalEnabled,
      globalEnabled,
      workspaceOverride: 'inherit',
    };
  }
  const wsKey = resolveWorkspacePolicyKey(state, workspacePath, projectRoot, platform);
  const override = wsKey ? state.workspaces[wsKey]?.overrides?.[skillKey] : undefined;
  if (override === 'enabled') {
    return { enabled: true, globalEnabled, workspaceOverride: 'enabled' };
  }
  if (override === 'disabled') {
    return { enabled: false, globalEnabled, workspaceOverride: 'disabled' };
  }
  return {
    enabled: globalEnabled,
    globalEnabled,
    workspaceOverride: 'inherit',
  };
}

/** Check if a skill is enabled in the given runtime lookup context (`cwd` + optional `projectRoot`). */
export function isSkillEnabledInContext(
  state: SkillManagerState,
  skill: SkillIdentityInput,
  cwd?: string,
  projectRoot?: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const key = buildSkillKey(skill, platform);
  const resolved = resolveSkillStatus(state, key, cwd, projectRoot, platform);
  if (resolved.workspaceOverride !== 'inherit' || !resolved.enabled) {
    return resolved.enabled;
  }
  // Also check file-path key fallback in case a policy was stored via resolved file path.
  if (skill.path && skill.baseDir) {
    const fileKey = `file:${normalizePathKey(skill.path, platform)}:${skill.name.trim()}`;
    const fileResolved = resolveSkillStatus(state, fileKey, cwd, projectRoot, platform);
    if (fileResolved.workspaceOverride !== 'inherit' || !fileResolved.enabled) {
      return fileResolved.enabled;
    }
  }
  return true;
}

/** Sanitize untrusted JSON loaded from disk into a valid `SkillManagerState`. */
export function sanitizeState(raw: unknown, platform: NodeJS.Platform = process.platform): SkillManagerState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return structuredClone(EMPTY_STATE);
  }
  const input = raw as Record<string, unknown>;
  const globalDisabled: Record<string, true> = {};
  if (input.globalDisabled && typeof input.globalDisabled === 'object' && !Array.isArray(input.globalDisabled)) {
    for (const [k, v] of Object.entries(input.globalDisabled as Record<string, unknown>)) {
      if (k.trim() && v === true) globalDisabled[k] = true;
    }
  }

  const workspaces: SkillManagerState['workspaces'] = {};
  if (input.workspaces && typeof input.workspaces === 'object' && !Array.isArray(input.workspaces)) {
    for (const [rawKey, record] of Object.entries(input.workspaces as Record<string, unknown>)) {
      if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
      const obj = record as Record<string, unknown>;
      const wsPath = typeof obj.path === 'string' && obj.path.trim() ? obj.path.trim() : rawKey.trim();
      const canonical = normalizePathKey(wsPath, platform);
      if (!canonical) continue;
      const overrides: Record<string, 'enabled' | 'disabled'> = {};
      if (obj.overrides && typeof obj.overrides === 'object' && !Array.isArray(obj.overrides)) {
        for (const [skillKey, val] of Object.entries(obj.overrides as Record<string, unknown>)) {
          if (skillKey.trim() && (val === 'enabled' || val === 'disabled')) {
            overrides[skillKey] = val;
          }
        }
      }
      if (Object.keys(overrides).length > 0) {
        workspaces[canonical] = {
          path: wsPath,
          ...(typeof obj.title === 'string' && obj.title.trim() ? { title: obj.title.trim() } : {}),
          overrides,
        };
      }
    }
  }

  const customWorkspaces: SkillManagerState['customWorkspaces'] = [];
  const seenCustom = new Set<string>();
  if (Array.isArray(input.customWorkspaces)) {
    for (const item of input.customWorkspaces) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const wsPath = typeof obj.path === 'string' ? obj.path.trim() : '';
      const canonical = normalizePathKey(wsPath, platform);
      if (!canonical || seenCustom.has(canonical)) continue;
      seenCustom.add(canonical);
      customWorkspaces.push({
        path: wsPath,
        ...(typeof obj.title === 'string' && obj.title.trim() ? { title: obj.title.trim() } : {}),
      });
    }
  }

  return {
    version: 1,
    globalDisabled,
    workspaces,
    customWorkspaces,
    marketRepositories: sanitizeMarketRepositories(input.marketRepositories),
  };
}

/** Apply a global enable/disable mutation to state (returns new state). */
export function setGlobalSkillEnabled(
  state: SkillManagerState,
  skillKey: string,
  enabled: boolean,
): SkillManagerState {
  const next = structuredClone(state);
  if (enabled) {
    delete next.globalDisabled[skillKey];
  } else {
    next.globalDisabled[skillKey] = true;
  }
  return next;
}

/**
 * Apply a workspace-level skill override mutation.
 * - `'inherit'` removes the workspace override so the skill follows global defaults.
 * - `'enabled'` / `'disabled'` writes an explicit per-workspace override.
 *   (Smart cleanup: if the new value equals the global state and `keepExplicit` is false,
 *    caller can choose whether to collapse back to `inherit` or keep explicit override.)
 */
export function setWorkspaceSkillOverride(
  state: SkillManagerState,
  workspacePath: string,
  skillKey: string,
  override: WorkspaceOverrideState,
  title?: string,
  platform: NodeJS.Platform = process.platform,
): SkillManagerState {
  const canonical = normalizePathKey(workspacePath, platform);
  if (!canonical) return state;
  const next = structuredClone(state);
  const existing = next.workspaces[canonical];

  if (override === 'inherit') {
    if (existing) {
      delete existing.overrides[skillKey];
      if (Object.keys(existing.overrides).length === 0) {
        delete next.workspaces[canonical];
      }
    }
    return next;
  }

  const record = existing ?? {
    path: workspacePath.trim(),
    ...(title?.trim() ? { title: title.trim() } : {}),
    overrides: {},
  };
  if (title?.trim()) record.title = title.trim();
  record.overrides[skillKey] = override;
  next.workspaces[canonical] = record;
  return next;
}

/** Clear all overrides for a single workspace so every skill follows global defaults. */
export function resetWorkspaceOverrides(
  state: SkillManagerState,
  workspacePath: string,
  platform: NodeJS.Platform = process.platform,
): SkillManagerState {
  const canonical = normalizePathKey(workspacePath, platform);
  if (!canonical || !Object.hasOwn(state.workspaces, canonical)) return state;
  const next = structuredClone(state);
  delete next.workspaces[canonical];
  return next;
}

/** Remove all references to a deleted/uninstalled skill key across global and workspace maps. */
export function purgeSkillKey(state: SkillManagerState, skillKey: string): SkillManagerState {
  const next = structuredClone(state);
  delete next.globalDisabled[skillKey];
  for (const [wsKey, record] of Object.entries(next.workspaces)) {
    delete record.overrides[skillKey];
    if (Object.keys(record.overrides).length === 0) {
      delete next.workspaces[wsKey];
    }
  }
  return next;
}

/** Safely check whether `candidatePath` is strictly a direct child of `rootDir` (1 segment deep). */
export function isDirectChildOfRoot(
  rootDir: string,
  candidatePath: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const rootKey = normalizePathKey(rootDir, platform);
  const candKey = normalizePathKey(candidatePath, platform);
  if (!rootKey || !candKey || rootKey === candKey) return false;
  const prefix = rootKey.endsWith('/') ? rootKey : `${rootKey}/`;
  if (!candKey.startsWith(prefix)) return false;
  const remainder = candKey.slice(prefix.length);
  return remainder.length > 0 && !remainder.includes('/') && remainder !== '.' && remainder !== '..';
}
