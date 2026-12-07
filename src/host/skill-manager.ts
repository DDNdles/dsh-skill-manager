import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseSkillDocument, renderSkillMarkdown } from '../core/frontmatter.js';
import {
  buildSkillKey,
  classifySkillGroup,
  isDirectChildOfRoot,
  isRemovableSource,
  isSkillEnabledInContext,
  normalizePathKey,
  purgeSkillKey,
  resetWorkspaceOverrides,
  resolveSkillStatus,
  setGlobalSkillEnabled,
  setWorkspaceSkillOverride,
} from '../core/policy.js';
import type {
  CreateSkillInput,
  SkillCatalogResponse,
  SkillDetailPayload,
  SkillDiagnosticItem,
  SkillListItem,
  SkillSourceBucket,
  WorkspaceEntry,
  WorkspaceOverrideState,
} from '../core/types.js';
import { getOptionalService } from './cordis-util.js';
import type { SkillManagerStore } from './store.js';

interface ScannedRootSkill {
  key: string;
  name: string;
  description: string;
  whenToUse?: string;
  source: SkillSourceBucket;
  rank: number;
  invocation: { modelInvocable: boolean; userInvocable: boolean };
  /** Realpath-resolved file path of SKILL.md or flat .md. */
  resolvedFilePath: string;
  /** Logical un-resolved file path inside the root. */
  logicalFilePath: string;
  /** Logical directory or file entry directly under the skill root (target for uninstall). */
  entryPath: string;
  /** Base directory for resource resolution (same as DSH `resourceBase.path`). */
  baseDir: string;
  isSymlink: boolean;
  symlinkTarget?: string;
  format: 'directory' | 'file';
  sizeBytes: number;
  body: string;
}

interface RootSpec {
  dir: string;
  source: SkillSourceBucket;
  rank: number;
  skipSystem?: boolean;
}

export interface SkillManagerOptions {
  dshHome: string;
  agentsHome: string;
}

const SYNC_PROVIDER_NAME = 'dsh-skill-manager-sync';
const MAX_BUNDLE_FILES = 64;

export class SkillManagerService {
  private invalidateRegistry: (() => void) | null = null;
  private origList: ((options?: any) => Promise<any[]>) | null = null;
  private origSnapshot: ((options?: any) => Promise<{ skills: any[]; complete: boolean }>) | null = null;
  private origGet: ((name: string, options?: any) => Promise<any>) | null = null;

  readonly dshSkillsDir: string;
  readonly agentsSkillsDir: string;

  constructor(
    private readonly ctx: any,
    private readonly store: SkillManagerStore,
    options: SkillManagerOptions,
  ) {
    this.dshSkillsDir = path.join(path.resolve(options.dshHome), 'skills');
    this.agentsSkillsDir = path.join(path.resolve(options.agentsHome), 'skills');
  }

  /**
   * Hook `ctx.skills` cleanly to enforce global & per-workspace enable/disable
   * policies across every consumer (model catalog, `skill` tool, `/skill` slash,
   * and client autocomplete) and restore original methods on plugin disposal.
   */
  install(): () => void {
    const skills = getOptionalService(this.ctx, 'skills');
    if (!skills) return () => undefined;

    const disposers: Array<() => void> = [];

    // 1. Register an empty observer provider strictly to obtain the public `control.invalidate()` handle.
    if (typeof skills.registerProvider === 'function') {
      try {
        const unregisterProvider = skills.registerProvider((control: { invalidate: () => void }) => {
          this.invalidateRegistry = () => {
            try {
              control.invalidate();
            } catch {
              // Ignore invalidation errors during teardown.
            }
          };
          return {
            name: SYNC_PROVIDER_NAME,
            list: async () => [],
            get: async () => undefined,
          };
        });
        disposers.push(() => {
          this.invalidateRegistry = null;
          unregisterProvider?.();
        });
      } catch (error) {
        getOptionalService(this.ctx, 'logger')?.warn?.(
          `[dsh-skill-manager] could not register invalidation handle: ${String(error)}`,
        );
      }
    }

    // 2. Wrap `snapshot`, `list`, and `get` while preserving exact property descriptors.
    const proto = Object.getPrototypeOf(skills);
    const snapshotDesc = Object.getOwnPropertyDescriptor(skills, 'snapshot');
    const listDesc = Object.getOwnPropertyDescriptor(skills, 'list');
    const getDesc = Object.getOwnPropertyDescriptor(skills, 'get');

    const rawSnapshot = snapshotDesc ? snapshotDesc.value : proto?.snapshot ?? skills.snapshot;
    const rawList = listDesc ? listDesc.value : proto?.list ?? skills.list;
    const rawGet = getDesc ? getDesc.value : proto?.get ?? skills.get;

    if (typeof rawSnapshot === 'function') {
      this.origSnapshot = (options?: any) => rawSnapshot.call(skills, options);
    }
    if (typeof rawList === 'function') {
      this.origList = (options?: any) => rawList.call(skills, options);
    }
    if (typeof rawGet === 'function') {
      this.origGet = (name: string, options?: any) => rawGet.call(skills, name, options);
    }

    let disposed = false;
    const service = this;

    if (typeof rawSnapshot === 'function') {
      const wrappedSnapshot = async function (this: any, options: any = {}) {
        const snap = await rawSnapshot.call(this, options);
        if (disposed || !snap || !Array.isArray(snap.skills)) return snap;
        const cwd = typeof options?.cwd === 'string' && options.cwd.trim() ? options.cwd : undefined;
        const projectRoot = cwd ? await findGitProjectRoot(cwd) : undefined;
        const state = service.store.getState();
        const filtered = snap.skills.filter((item: any) =>
          isSkillEnabledInContext(
            state,
            {
              name: item.name,
              source: item.source,
              provider: item.provider,
              baseDir: item.resourceBase?.kind === 'directory' ? item.resourceBase.path : undefined,
              path: item.path,
            },
            cwd,
            projectRoot,
          ),
        );
        return { ...snap, skills: filtered };
      };
      skills.snapshot = wrappedSnapshot;
      disposers.push(() => {
        disposed = true;
        const cur = Object.getOwnPropertyDescriptor(skills, 'snapshot');
        if (cur?.value === wrappedSnapshot) {
          if (snapshotDesc) Object.defineProperty(skills, 'snapshot', snapshotDesc);
          else delete skills.snapshot;
        }
      });
    }

    if (typeof rawList === 'function') {
      const wrappedList = async function (this: any, options: any = {}) {
        const rows = await rawList.call(this, options);
        if (disposed || !Array.isArray(rows)) return rows;
        const cwd = typeof options?.cwd === 'string' && options.cwd.trim() ? options.cwd : undefined;
        const projectRoot = cwd ? await findGitProjectRoot(cwd) : undefined;
        const state = service.store.getState();
        return rows.filter((item: any) =>
          isSkillEnabledInContext(
            state,
            {
              name: item.name,
              source: item.source,
              provider: item.provider,
              baseDir: item.resourceBase?.kind === 'directory' ? item.resourceBase.path : undefined,
              path: item.path,
            },
            cwd,
            projectRoot,
          ),
        );
      };
      skills.list = wrappedList;
      disposers.push(() => {
        disposed = true;
        const cur = Object.getOwnPropertyDescriptor(skills, 'list');
        if (cur?.value === wrappedList) {
          if (listDesc) Object.defineProperty(skills, 'list', listDesc);
          else delete skills.list;
        }
      });
    }

    if (typeof rawGet === 'function') {
      const wrappedGet = async function (this: any, name: string, options: any = {}) {
        const def = await rawGet.call(this, name, options);
        if (disposed || !def) return def;
        const cwd = typeof options?.cwd === 'string' && options.cwd.trim() ? options.cwd : undefined;
        const projectRoot = cwd ? await findGitProjectRoot(cwd) : undefined;
        const state = service.store.getState();
        const allowed = isSkillEnabledInContext(
          state,
          {
            name: def.name,
            source: def.source,
            provider: def.provider,
            baseDir: def.resourceBase?.kind === 'directory' ? def.resourceBase.path : undefined,
            path: def.path,
          },
          cwd,
          projectRoot,
        );
        return allowed ? def : undefined;
      };
      skills.get = wrappedGet;
      disposers.push(() => {
        disposed = true;
        const cur = Object.getOwnPropertyDescriptor(skills, 'get');
        if (cur?.value === wrappedGet) {
          if (getDesc) Object.defineProperty(skills, 'get', getDesc);
          else delete skills.get;
        }
      });
    }

    return () => {
      disposed = true;
      for (let i = disposers.length - 1; i >= 0; i -= 1) {
        try {
          disposers[i]();
        } catch {
          // Best-effort cleanup.
        }
      }
      this.origSnapshot = null;
      this.origList = null;
      this.origGet = null;
    };
  }

  /** Trigger DSH's `SkillRegistry` cache invalidation + `skills/change` notification. */
  notifySkillsChanged(): void {
    this.invalidateRegistry?.();
  }

  /** Collect all known workspaces (DSH WorkspaceRegistry + custom + override-bearing). */
  async listWorkspaces(): Promise<WorkspaceEntry[]> {
    const state = this.store.getState();
    const byKey = new Map<string, WorkspaceEntry>();

    const registry = getOptionalService(this.ctx, 'workspaceRegistry');
    if (registry && typeof registry.list === 'function') {
      try {
        const entities = registry.list();
        for (const ws of entities) {
          if (!ws || typeof ws.path !== 'string') continue;
          const key = normalizePathKey(ws.path);
          if (!key || byKey.has(key)) continue;
          const exists = await isExistingDirectory(ws.path);
          const overrides = state.workspaces[key]?.overrides ?? {};
          const projectSkillCount = exists ? await this.countProjectSkills(ws.path) : 0;
          byKey.set(key, {
            id: String(ws.id ?? key),
            title: String(ws.title || path.basename(ws.path) || ws.path),
            path: ws.path,
            canonicalKey: key,
            origin: 'registry',
            exists,
            sessionCount: Array.isArray(ws.sessionIds) ? ws.sessionIds.length : 0,
            overrideCount: Object.keys(overrides).length,
            projectSkillCount,
          });
        }
      } catch {
        // Workspace registry may not be initialized in minimal profiles.
      }
    }

    // Add custom workspaces configured by user.
    for (const custom of state.customWorkspaces) {
      const key = normalizePathKey(custom.path);
      if (!key || byKey.has(key)) continue;
      const exists = await isExistingDirectory(custom.path);
      const overrides = state.workspaces[key]?.overrides ?? {};
      const projectSkillCount = exists ? await this.countProjectSkills(custom.path) : 0;
      byKey.set(key, {
        id: `custom:${key}`,
        title: custom.title || path.basename(custom.path) || custom.path,
        path: custom.path,
        canonicalKey: key,
        origin: 'custom',
        exists,
        sessionCount: 0,
        overrideCount: Object.keys(overrides).length,
        projectSkillCount,
      });
    }

    // Ensure any workspace with saved overrides is also listed.
    for (const [key, record] of Object.entries(state.workspaces)) {
      if (byKey.has(key)) continue;
      const exists = await isExistingDirectory(record.path);
      const projectSkillCount = exists ? await this.countProjectSkills(record.path) : 0;
      byKey.set(key, {
        id: `policy:${key}`,
        title: record.title || path.basename(record.path) || record.path,
        path: record.path,
        canonicalKey: key,
        origin: 'custom',
        exists,
        sessionCount: 0,
        overrideCount: Object.keys(record.overrides).length,
        projectSkillCount,
      });
    }

    // Include workingDirectory.defaultDirectory as a fallback if no workspace exists yet.
    const workingDir = getOptionalService(this.ctx, 'workingDirectory');
    const defaultDir = typeof workingDir?.defaultDirectory === 'string' ? workingDir.defaultDirectory.trim() : '';
    if (defaultDir) {
      const key = normalizePathKey(defaultDir);
      if (key && !byKey.has(key) && (await isExistingDirectory(defaultDir))) {
        const overrides = state.workspaces[key]?.overrides ?? {};
        const projectSkillCount = await this.countProjectSkills(defaultDir);
        byKey.set(key, {
          id: `default:${key}`,
          title: path.basename(defaultDir) || defaultDir,
          path: defaultDir,
          canonicalKey: key,
          origin: 'default',
          exists: true,
          sessionCount: 0,
          overrideCount: Object.keys(overrides).length,
          projectSkillCount,
        });
      }
    }

    return [...byKey.values()];
  }

  /**
   * Build the complete skill catalog for either Global Defaults (`workspacePath = null`)
   * or a specific Workspace (`workspacePath = '/abs/path'`).
   */
  async getCatalog(rawWorkspacePath?: string | null): Promise<SkillCatalogResponse> {
    const workspaces = await this.listWorkspaces();
    const workspacePath = typeof rawWorkspacePath === 'string' && rawWorkspacePath.trim()
      ? path.resolve(rawWorkspacePath.trim())
      : null;
    const workspaceCanonicalKey = workspacePath ? normalizePathKey(workspacePath) : null;
    const matchedWorkspace = workspaceCanonicalKey
      ? workspaces.find((ws) => ws.canonicalKey === workspaceCanonicalKey)
      : undefined;
    const projectRoot = workspacePath ? await findGitProjectRoot(workspacePath) : undefined;

    const state = this.store.getState();

    // 1. Scan known filesystem roots directly (gives us symlinks, diagnostics, sizes, and shadowed duplicates).
    const rootSpecs: RootSpec[] = [];
    let projectDshSkillsDir: string | undefined;
    let projectAgentsSkillsDir: string | undefined;
    if (projectRoot) {
      projectDshSkillsDir = path.join(projectRoot, '.dsh', 'skills');
      projectAgentsSkillsDir = path.join(projectRoot, '.agents', 'skills');
      rootSpecs.push(
        { dir: projectDshSkillsDir, source: 'project-dsh', rank: 100 },
        { dir: projectAgentsSkillsDir, source: 'project-agents', rank: 200 },
      );
    }
    rootSpecs.push(
      { dir: this.dshSkillsDir, source: 'user-dsh', rank: 400, skipSystem: true },
      { dir: this.agentsSkillsDir, source: 'user-agents', rank: 500 },
    );

    const fsScanned: ScannedRootSkill[] = [];
    const diagnostics: SkillDiagnosticItem[] = [];
    for (const root of rootSpecs) {
      const { skills, diagnostics: rootDiags } = await scanSkillRoot(root);
      fsScanned.push(...skills);
      diagnostics.push(...rootDiags);
    }

    // 2. Also query DSH's unfiltered `ctx.skills` (with default preset scope when available)
    //    so bundled skills (`office*`), preset skills (`dsh-doc`), and runtime skills are included!
    const registrySummaries = await this.readUnfilteredRegistrySkills(workspacePath ?? undefined);

    const fsByKey = new Map<string, ScannedRootSkill>();
    for (const item of fsScanned) {
      fsByKey.set(item.key, item);
    }

    const items: SkillListItem[] = [];
    const seenKeys = new Set<string>();

    // Add all filesystem-discovered skills (preserving exact root precedence for shadowing analysis).
    for (const scanned of fsScanned) {
      if (seenKeys.has(scanned.key)) continue;
      seenKeys.add(scanned.key);
      const status = resolveSkillStatus(state, scanned.key, workspacePath, projectRoot);
      items.push({
        key: scanned.key,
        name: scanned.name,
        description: scanned.description,
        ...(scanned.whenToUse ? { whenToUse: scanned.whenToUse } : {}),
        source: scanned.source,
        group: classifySkillGroup(scanned.source),
        provider: 'filesystem',
        invocation: scanned.invocation,
        path: scanned.resolvedFilePath,
        entryPath: scanned.entryPath,
        baseDir: scanned.baseDir,
        isSymlink: scanned.isSymlink,
        ...(scanned.symlinkTarget ? { symlinkTarget: scanned.symlinkTarget } : {}),
        format: scanned.format,
        removable: isRemovableSource(scanned.source),
        enabled: status.enabled,
        globalEnabled: status.globalEnabled,
        workspaceOverride: status.workspaceOverride,
        shadowed: false,
        isProjectLocal: scanned.source === 'project-dsh' || scanned.source === 'project-agents',
        sizeBytes: scanned.sizeBytes,
      });
    }

    // Merge registry skills not already represented by our filesystem root scan (bundled, preset custom, runtime).
    for (const reg of registrySummaries) {
      const baseDir = reg.resourceBase?.kind === 'directory' ? reg.resourceBase.path : undefined;
      const key = buildSkillKey({
        name: reg.name,
        source: reg.source,
        provider: reg.provider,
        baseDir,
        path: reg.path,
      });
      if (seenKeys.has(key)) continue;
      // Avoid duplicating a skill already found by filesystem scan under the same source + name.
      if (
        (reg.source === 'user-dsh' ||
          reg.source === 'user-agents' ||
          reg.source === 'project-dsh' ||
          reg.source === 'project-agents') &&
        fsScanned.some((s) => s.source === reg.source && s.name === reg.name)
      ) {
        continue;
      }
      seenKeys.add(key);
      const status = resolveSkillStatus(state, key, workspacePath, projectRoot);
      const removable =
        isRemovableSource(reg.source) &&
        baseDir !== undefined &&
        this.isAllowedRemovablePath(baseDir, projectRoot);
      items.push({
        key,
        name: reg.name,
        description: reg.description,
        ...(reg.whenToUse ? { whenToUse: reg.whenToUse } : {}),
        source: reg.source,
        group: classifySkillGroup(reg.source),
        provider: reg.provider ?? 'runtime',
        invocation: reg.invocation ?? { modelInvocable: true, userInvocable: true },
        ...(reg.path ? { path: reg.path } : {}),
        ...(baseDir ? { baseDir } : {}),
        isSymlink: false,
        format: baseDir ? 'directory' : 'virtual',
        removable,
        enabled: status.enabled,
        globalEnabled: status.globalEnabled,
        workspaceOverride: status.workspaceOverride,
        shadowed: false,
        isProjectLocal: reg.source === 'project-dsh' || reg.source === 'project-agents',
      });
    }

    // Determine shadowing among enabled skills sharing the same `name` according to DSH precedence.
    const ranked = [...items].sort((a, b) => sourceRank(a.source) - sourceRank(b.source) || a.name.localeCompare(b.name));
    const winnersByName = new Map<string, SkillListItem>();
    for (const item of ranked) {
      if (!item.enabled) continue;
      const existing = winnersByName.get(item.name);
      if (!existing) {
        winnersByName.set(item.name, item);
      } else {
        item.shadowed = true;
        item.shadowedBy = existing.source;
      }
    }

    // Sort for presentation: workspace -> user -> builtin, then alphabetically by name.
    const groupOrder: Record<SkillListItem['group'], number> = { workspace: 0, user: 1, builtin: 2 };
    items.sort((a, b) => {
      const g = groupOrder[a.group] - groupOrder[b.group];
      if (g !== 0) return g;
      return a.name.localeCompare(b.name) || sourceRank(a.source) - sourceRank(b.source);
    });

    const summary = {
      total: items.length,
      enabled: items.filter((s) => s.enabled).length,
      disabled: items.filter((s) => !s.enabled).length,
      workspaceSkills: items.filter((s) => s.group === 'workspace').length,
      userSkills: items.filter((s) => s.group === 'user').length,
      builtinSkills: items.filter((s) => s.group === 'builtin').length,
      overrideCount: items.filter((s) => s.workspaceOverride !== 'inherit').length,
      diagnosticCount: diagnostics.length,
    };

    return {
      workspacePath,
      workspaceTitle: matchedWorkspace?.title ?? (workspacePath ? path.basename(workspacePath) || workspacePath : null),
      workspaceCanonicalKey,
      workspaces,
      skills: items,
      diagnostics,
      summary,
      roots: {
        dshSkillsDir: this.dshSkillsDir,
        agentsSkillsDir: this.agentsSkillsDir,
        ...(projectDshSkillsDir ? { projectDshSkillsDir } : {}),
        ...(projectAgentsSkillsDir ? { projectAgentsSkillsDir } : {}),
      },
      canOpenNativePath: true,
    };
  }

  /** Load full SKILL.md content and bundle file listing for inspection. */
  async getSkillDetail(skillKey: string, workspacePath?: string | null): Promise<SkillDetailPayload> {
    const catalog = await this.getCatalog(workspacePath);
    const item = catalog.skills.find((s) => s.key === skillKey);
    if (!item) {
      throw new Error(`Skill "${skillKey}" was not found.`);
    }

    let content = '';
    let files: string[] = [];

    if (item.path) {
      try {
        const raw = await fs.readFile(item.path, 'utf8');
        const parsed = parseSkillDocument(raw);
        content = parsed.ok ? parsed.body : raw;
      } catch {
        // Fall through to registry lookup.
      }
    }

    if (!content) {
      const regDef = await this.readUnfilteredRegistrySkillDetail(item.name, workspacePath ?? undefined);
      if (regDef?.content) content = regDef.content;
    }

    if (item.baseDir && item.format === 'directory') {
      files = await listRelativeFiles(item.baseDir, MAX_BUNDLE_FILES);
    } else if (item.path) {
      files = [path.basename(item.path)];
    }

    return {
      key: item.key,
      name: item.name,
      description: item.description,
      ...(item.whenToUse ? { whenToUse: item.whenToUse } : {}),
      source: item.source,
      provider: item.provider,
      ...(item.path ? { path: item.path } : {}),
      ...(item.entryPath ? { entryPath: item.entryPath } : {}),
      ...(item.baseDir ? { baseDir: item.baseDir } : {}),
      isSymlink: item.isSymlink,
      ...(item.symlinkTarget ? { symlinkTarget: item.symlinkTarget } : {}),
      invocation: item.invocation,
      content,
      files,
      removable: item.removable,
      enabled: item.enabled,
      globalEnabled: item.globalEnabled,
      workspaceOverride: item.workspaceOverride,
    };
  }

  /**
   * Toggle a skill ON or OFF either globally (`workspacePath = null`)
   * or specifically for one workspace (`workspacePath = '/abs/path'`).
   */
  async toggleSkill(params: {
    key: string;
    enabled: boolean;
    workspacePath?: string | null;
    workspaceTitle?: string;
  }): Promise<SkillCatalogResponse> {
    const key = params.key.trim();
    if (!key) throw new Error('Skill key is required.');
    const workspacePath = params.workspacePath?.trim() ? path.resolve(params.workspacePath.trim()) : null;

    this.store.update((current) => {
      if (!workspacePath) {
        return setGlobalSkillEnabled(current, key, params.enabled);
      }
      const globalEnabled = current.globalDisabled[key] !== true;
      // When toggling a workspace skill back to match global default, collapse to `inherit`
      // so the workspace override list stays clean and reflects genuine divergences.
      const nextOverride: WorkspaceOverrideState =
        params.enabled === globalEnabled ? 'inherit' : params.enabled ? 'enabled' : 'disabled';
      return setWorkspaceSkillOverride(current, workspacePath, key, nextOverride, params.workspaceTitle);
    });

    this.notifySkillsChanged();
    return this.getCatalog(workspacePath);
  }

  /** Explicitly set a workspace override (`inherit` / `enabled` / `disabled`). */
  async setWorkspaceOverride(params: {
    key: string;
    workspacePath: string;
    override: WorkspaceOverrideState;
    workspaceTitle?: string;
  }): Promise<SkillCatalogResponse> {
    const key = params.key.trim();
    const workspacePath = path.resolve(params.workspacePath.trim());
    if (!key || !workspacePath) throw new Error('Both skill key and workspacePath are required.');
    this.store.update((current) =>
      setWorkspaceSkillOverride(current, workspacePath, key, params.override, params.workspaceTitle),
    );
    this.notifySkillsChanged();
    return this.getCatalog(workspacePath);
  }

  /** Reset all per-workspace overrides for one workspace back to global defaults. */
  async resetWorkspace(workspacePath: string): Promise<SkillCatalogResponse> {
    const resolved = path.resolve(workspacePath.trim());
    this.store.update((current) => resetWorkspaceOverrides(current, resolved));
    this.notifySkillsChanged();
    return this.getCatalog(resolved);
  }

  /** Register a custom workspace directory for per-workspace skill management. */
  async addCustomWorkspace(rawPath: string, title?: string): Promise<SkillCatalogResponse> {
    const resolved = path.resolve(rawPath.trim());
    if (!(await isExistingDirectory(resolved))) {
      throw new Error(`Directory does not exist or is not accessible: ${resolved}`);
    }
    const canonical = normalizePathKey(resolved);
    this.store.update((current) => {
      const next = structuredClone(current);
      if (!next.customWorkspaces.some((w) => normalizePathKey(w.path) === canonical)) {
        next.customWorkspaces.push({
          path: resolved,
          ...(title?.trim() ? { title: title.trim() } : {}),
        });
      }
      return next;
    });
    return this.getCatalog(resolved);
  }

  /** Remove a custom workspace bookmark (also resets its overrides if requested). */
  async removeCustomWorkspace(rawPath: string): Promise<SkillCatalogResponse> {
    const resolved = path.resolve(rawPath.trim());
    const canonical = normalizePathKey(resolved);
    this.store.update((current) => {
      const next = resetWorkspaceOverrides(current, resolved);
      next.customWorkspaces = next.customWorkspaces.filter((w) => normalizePathKey(w.path) !== canonical);
      return next;
    });
    this.notifySkillsChanged();
    return this.getCatalog(null);
  }

  /**
   * Safely uninstall a filesystem skill from `~/.dsh/skills`, `~/.agents/skills`,
   * `<projectRoot>/.dsh/skills`, or `<projectRoot>/.agents/skills`.
   *
   * Symlinks and Windows NTFS junctions are unlinked directly so the target
   * directory elsewhere on disk is NEVER modified or deleted.
   */
  async uninstallSkill(params: { key: string; workspacePath?: string | null }): Promise<{
    removedPath: string;
    wasSymlink: boolean;
    catalog: SkillCatalogResponse;
  }> {
    const workspacePath = params.workspacePath?.trim() ? path.resolve(params.workspacePath.trim()) : null;
    const projectRoot = workspacePath ? await findGitProjectRoot(workspacePath) : undefined;
    const catalog = await this.getCatalog(workspacePath);
    const item = catalog.skills.find((s) => s.key === params.key);
    if (!item) {
      throw new Error(`Skill "${params.key}" not found.`);
    }
    if (!item.removable || !item.entryPath) {
      throw new Error(`Skill "${item.name}" is built-in or read-only and cannot be uninstalled (you can disable it instead).`);
    }

    const entryPath = path.resolve(item.entryPath);
    if (!this.isAllowedRemovablePath(entryPath, projectRoot)) {
      throw new Error(`Refusing to uninstall path outside managed skill roots: ${entryPath}`);
    }
    if (path.basename(entryPath) === '.system') {
      throw new Error('Refusing to remove protected ".system" directory.');
    }

    let wasSymlink = false;
    const info = await fs.lstat(entryPath);
    if (info.isSymbolicLink()) {
      wasSymlink = true;
      await removeSymlinkOrJunction(entryPath);
    } else if (info.isDirectory()) {
      await fs.rm(entryPath, { recursive: true, force: true });
    } else if (info.isFile()) {
      await fs.rm(entryPath, { force: true });
    } else {
      throw new Error(`Unsupported filesystem entry type at ${entryPath}`);
    }

    this.store.update((current) => purgeSkillKey(current, item.key));
    this.notifySkillsChanged();
    return {
      removedPath: entryPath,
      wasSymlink,
      catalog: await this.getCatalog(workspacePath),
    };
  }

  /** Create a new directory-bundle skill in either `~/.dsh/skills` or `<workspace>/.dsh/skills`. */
  async createSkill(input: CreateSkillInput): Promise<{ createdPath: string; catalog: SkillCatalogResponse }> {
    const markdown = renderSkillMarkdown({
      name: input.name,
      description: input.description,
      whenToUse: input.whenToUse,
      content: input.content,
      modelInvocable: input.modelInvocable,
      userInvocable: input.userInvocable,
    });
    const skillName = input.name.trim();
    const workspacePath = input.workspacePath?.trim() ? path.resolve(input.workspacePath.trim()) : null;
    let targetRoot = this.dshSkillsDir;
    if (input.target === 'workspace') {
      if (!workspacePath) throw new Error('Select a workspace before creating a workspace-scoped skill.');
      const projectRoot = await findGitProjectRoot(workspacePath);
      targetRoot = path.join(projectRoot, '.dsh', 'skills');
    }

    const skillDir = path.join(targetRoot, skillName);
    if (!isDirectChildOfRoot(targetRoot, skillDir)) {
      throw new Error(`Invalid skill directory path: ${skillDir}`);
    }
    if (existsSync(skillDir)) {
      throw new Error(`A skill named "${skillName}" already exists in ${targetRoot}.`);
    }
    await fs.mkdir(skillDir, { recursive: true });
    const skillFile = path.join(skillDir, 'SKILL.md');
    await fs.writeFile(skillFile, markdown, 'utf8');

    this.notifySkillsChanged();
    return {
      createdPath: skillFile,
      catalog: await this.getCatalog(workspacePath),
    };
  }

  /** Open a managed skill directory or root in the host OS file manager. */
  async openSkillDirectory(targetPath: string, workspacePath?: string | null): Promise<{ opened: string }> {
    const resolved = path.resolve(targetPath.trim());
    const projectRoot = workspacePath?.trim() ? await findGitProjectRoot(path.resolve(workspacePath.trim())) : undefined;
    const allowedRoots = this.getAllowedRoots(projectRoot);
    const resolvedKey = normalizePathKey(resolved);
    const allowed = allowedRoots.some((root) => {
      const rk = normalizePathKey(root);
      return resolvedKey === rk || resolvedKey.startsWith(`${rk}/`);
    });
    if (!allowed) {
      throw new Error(`Refusing to open path outside skill directories: ${resolved}`);
    }
    await fs.mkdir(resolved, { recursive: true });
    openNativeDirectory(resolved);
    return { opened: resolved };
  }

  private getAllowedRoots(projectRoot?: string): string[] {
    const roots = [this.dshSkillsDir, this.agentsSkillsDir];
    if (projectRoot) {
      roots.push(path.join(projectRoot, '.dsh', 'skills'), path.join(projectRoot, '.agents', 'skills'));
    }
    return roots;
  }

  private isAllowedRemovablePath(entryPath: string, projectRoot?: string): boolean {
    const roots = this.getAllowedRoots(projectRoot);
    return roots.some((root) => isDirectChildOfRoot(root, entryPath));
  }

  private async countProjectSkills(workspacePath: string): Promise<number> {
    const projectRoot = await findGitProjectRoot(workspacePath);
    const [dshRes, agentsRes] = await Promise.all([
      scanSkillRoot({ dir: path.join(projectRoot, '.dsh', 'skills'), source: 'project-dsh', rank: 100 }),
      scanSkillRoot({ dir: path.join(projectRoot, '.agents', 'skills'), source: 'project-agents', rank: 200 }),
    ]);
    return dshRes.skills.length + agentsRes.skills.length;
  }

  private async readUnfilteredRegistrySkills(cwd?: string): Promise<any[]> {
    const listFn = this.origList ?? ((opts: any) => getOptionalService(this.ctx, 'skills')?.list?.(opts));
    if (typeof listFn !== 'function') return [];
    const presets = getOptionalService(this.ctx, 'agentPresets');
    let lease: any;
    try {
      if (presets && typeof presets.acquireScope === 'function') {
        try {
          lease = await presets.acquireScope(undefined);
        } catch {
          lease = undefined;
        }
      }
      const scope = lease?.key;
      const rows = await listFn({ cwd, scope });
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    } finally {
      await disposeLease(lease);
    }
  }

  private async readUnfilteredRegistrySkillDetail(name: string, cwd?: string): Promise<any | undefined> {
    const getFn = this.origGet ?? ((n: string, opts: any) => getOptionalService(this.ctx, 'skills')?.get?.(n, opts));
    if (typeof getFn !== 'function') return undefined;
    const presets = getOptionalService(this.ctx, 'agentPresets');
    let lease: any;
    try {
      if (presets && typeof presets.acquireScope === 'function') {
        try {
          lease = await presets.acquireScope(undefined);
        } catch {
          lease = undefined;
        }
      }
      return await getFn(name, { cwd, scope: lease?.key });
    } catch {
      return undefined;
    } finally {
      await disposeLease(lease);
    }
  }
}

async function disposeLease(lease: any): Promise<void> {
  if (!lease) return;
  try {
    if (typeof lease[Symbol.asyncDispose] === 'function') {
      await lease[Symbol.asyncDispose]();
    } else if (typeof lease.dispose === 'function') {
      await lease.dispose();
    }
  } catch {
    // Ignore scope cleanup errors.
  }
}

function sourceRank(source: string): number {
  switch (source) {
    case 'project-dsh':
      return 100;
    case 'project-agents':
      return 200;
    case 'runtime':
      return 250;
    case 'custom':
      return 300;
    case 'user-dsh':
      return 400;
    case 'user-agents':
      return 500;
    case 'bundled':
      return 600;
    default:
      return 700;
  }
}

async function isExistingDirectory(dirPath: string): Promise<boolean> {
  try {
    const info = await fs.stat(dirPath);
    return info.isDirectory();
  } catch {
    return false;
  }
}

async function findGitProjectRoot(cwd: string): Promise<string> {
  let current = path.resolve(cwd);
  while (true) {
    try {
      await fs.access(path.join(current, '.git'));
      return current;
    } catch {
      // Continue walking upward.
    }
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(cwd);
    current = parent;
  }
}

async function scanSkillRoot(root: RootSpec): Promise<{
  skills: ScannedRootSkill[];
  diagnostics: SkillDiagnosticItem[];
}> {
  const skills: ScannedRootSkill[] = [];
  const diagnostics: SkillDiagnosticItem[] = [];
  let entries;
  try {
    entries = await fs.readdir(root.dir, { withFileTypes: true, encoding: 'utf8' });
  } catch (error: any) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
      return { skills, diagnostics };
    }
    diagnostics.push({
      path: root.dir,
      source: root.source,
      code: 'read-error',
      message: error instanceof Error ? error.message : String(error),
    });
    return { skills, diagnostics };
  }

  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (root.skipSystem && entry.name === '.system') continue;
    const entryPath = path.join(root.dir, entry.name);
    let isSymlink = entry.isSymbolicLink();
    let symlinkTarget: string | undefined;
    let effectiveType: 'directory' | 'file' | 'other' = 'other';

    if (isSymlink) {
      try {
        symlinkTarget = await fs.readlink(entryPath);
        const targetStat = await fs.stat(entryPath);
        if (targetStat.isDirectory()) effectiveType = 'directory';
        else if (targetStat.isFile()) effectiveType = 'file';
      } catch (error) {
        diagnostics.push({
          path: entryPath,
          source: root.source,
          code: 'read-error',
          message: `Broken symbolic link: ${error instanceof Error ? error.message : String(error)}`,
        });
        continue;
      }
    } else if (entry.isDirectory()) {
      effectiveType = 'directory';
    } else if (entry.isFile()) {
      effectiveType = 'file';
    } else {
      try {
        const linfo = await fs.lstat(entryPath);
        isSymlink = linfo.isSymbolicLink();
        const sinfo = await fs.stat(entryPath);
        if (sinfo.isDirectory()) effectiveType = 'directory';
        else if (sinfo.isFile()) effectiveType = 'file';
      } catch {
        continue;
      }
    }

    let logicalFilePath: string;
    let baseDir: string;
    let format: 'directory' | 'file';

    if (effectiveType === 'directory') {
      logicalFilePath = path.join(entryPath, 'SKILL.md');
      baseDir = entryPath;
      format = 'directory';
    } else if (effectiveType === 'file' && entry.name.endsWith('.md')) {
      logicalFilePath = entryPath;
      baseDir = root.dir;
      format = 'file';
    } else {
      continue;
    }

    let rawContent: string;
    let resolvedFilePath: string;
    let sizeBytes: number;
    try {
      resolvedFilePath = await fs.realpath(logicalFilePath);
      const fileStat = await fs.stat(resolvedFilePath);
      if (!fileStat.isFile()) continue;
      sizeBytes = fileStat.size;
      rawContent = await fs.readFile(resolvedFilePath, 'utf8');
    } catch (error: any) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
        continue;
      }
      diagnostics.push({
        path: logicalFilePath,
        source: root.source,
        code: 'read-error',
        message: error instanceof Error ? error.message : String(error),
      });
      continue;
    }

    const parsed = parseSkillDocument(rawContent);
    if (!parsed.ok) {
      diagnostics.push({
        path: logicalFilePath,
        source: root.source,
        code: parsed.code,
        message: parsed.message,
      });
      continue;
    }

    const key = buildSkillKey({
      name: parsed.name,
      source: root.source,
      provider: 'filesystem',
      baseDir,
      path: resolvedFilePath,
    });

    skills.push({
      key,
      name: parsed.name,
      description: parsed.description,
      ...(parsed.whenToUse ? { whenToUse: parsed.whenToUse } : {}),
      source: root.source,
      rank: root.rank,
      invocation: parsed.invocation,
      resolvedFilePath,
      logicalFilePath,
      entryPath,
      baseDir,
      isSymlink,
      ...(symlinkTarget ? { symlinkTarget } : {}),
      format,
      sizeBytes,
      body: parsed.body,
    });
  }

  return { skills, diagnostics };
}

async function listRelativeFiles(baseDir: string, limit: number): Promise<string[]> {
  const results: string[] = [];
  async function walk(current: string, prefix: string): Promise<void> {
    if (results.length >= limit) return;
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true, encoding: 'utf8' });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (results.length >= limit) return;
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(path.join(current, entry.name), rel);
      } else {
        results.push(rel);
      }
    }
  }
  await walk(baseDir, '');
  return results;
}

async function removeSymlinkOrJunction(linkPath: string): Promise<void> {
  try {
    await fs.unlink(linkPath);
  } catch (error: any) {
    // On some Windows setups, directory junctions require rmdir instead of unlink.
    if (process.platform === 'win32' && (error?.code === 'EPERM' || error?.code === 'EISDIR')) {
      await fs.rmdir(linkPath);
      return;
    }
    throw error;
  }
}

function openNativeDirectory(dirPath: string): void {
  if (process.platform === 'win32') {
    const child = spawn('explorer.exe', [dirPath], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } else if (process.platform === 'darwin') {
    const child = spawn('open', [dirPath], { detached: true, stdio: 'ignore' });
    child.unref();
  } else {
    const child = spawn('xdg-open', [dirPath], { detached: true, stdio: 'ignore' });
    child.unref();
  }
}
