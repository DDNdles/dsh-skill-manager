import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseSkillDocument } from '../core/frontmatter.js';
import {
  AWESOME_DSH_SKILLS_ENDPOINTS,
  DEFAULT_MARKET_PAGE_SIZE,
  githubRepository,
  isMarketSkillDirectory,
  marketSkillName,
  MAX_MARKET_PAGE_SIZE,
  MAX_MARKET_SOURCES,
  MAX_SOURCE_SKILLS,
  parseAwesomeDshSkillsCatalog,
  repositoryDirectory,
  repositorySourceId,
  type MarketCatalogEntry,
  type MarketRepository,
  type MarketSkill,
  type MarketSkillListQuery,
  type MarketSkillPageResponse,
} from '../core/market.js';
import type { SkillManagerStore } from './store.js';

const MAX_UPSTREAM_BYTES = 4 * 1024 * 1024;
const MAX_TREE_BYTES = 8 * 1024 * 1024;
const MAX_SKILL_BYTES = 8 * 1024 * 1024;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 256;
const UPSTREAM_TTL_MS = 10 * 60 * 1000;
const DISK_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DISK_CACHE_FILE = 'market-catalog-cache.json';

type BlobEntry = { relative: string; upstream: string; size: number; sha: string; mode: string };

interface DiskCatalogCache {
  fetchedAt: number;
  entries: MarketCatalogEntry[];
}

async function readBounded(response: Response, maxBytes: number): Promise<Buffer> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Upstream returned HTTP ${response.status}.`);
  }
  if (!response.body) throw new Error('Upstream returned an empty response.');
  const reader = response.body.getReader();
  const buffers: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(buffers, length);
      length += value.length;
      if (length > maxBytes) throw new Error('Upstream response exceeds the download limit.');
      buffers.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function safePath(relative: string): boolean {
  return relative.split('/').every((part) =>
    part.length > 0 &&
    part !== '.' &&
    part !== '..' &&
    part.toLowerCase() !== '.git' &&
    !/[<>:"\\|?*\u0000-\u001f]|[. ]$/.test(part) &&
    !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part),
  );
}

function manifestFor(tree: unknown, directory: string): BlobEntry[] {
  const payload = tree as { truncated?: boolean; tree?: unknown[] } | null;
  if (payload?.truncated || !Array.isArray(payload?.tree)) throw new Error('GitHub returned an incomplete skill tree.');
  const prefix = directory ? `${directory}/` : '';
  const paths = new Map<string, string>();
  const files: BlobEntry[] = [];
  let bytes = 0;
  for (const entry of payload.tree as Array<Record<string, unknown>>) {
    if (typeof entry.path !== 'string' || !entry.path.startsWith(prefix)) continue;
    const relative = entry.path.slice(prefix.length);
    if (!safePath(relative)) throw new Error('The upstream skill contains an unsupported path.');
    const key = relative.toLowerCase();
    if (paths.has(key)) throw new Error('The upstream skill contains conflicting paths.');
    paths.set(key, String(entry.type));
    if (entry.type === 'tree' && entry.mode === '040000') continue;
    if (
      entry.type !== 'blob' ||
      (entry.mode !== '100644' && entry.mode !== '100755') ||
      typeof entry.sha !== 'string' ||
      !/^[a-f0-9]{40}$/.test(entry.sha) ||
      typeof entry.size !== 'number' ||
      !Number.isSafeInteger(entry.size) ||
      entry.size < 0 ||
      entry.size > MAX_FILE_BYTES
    ) {
      throw new Error('The upstream skill contains an unsupported file, link, or submodule.');
    }
    bytes += entry.size;
    files.push({ relative, upstream: entry.path, size: entry.size, sha: entry.sha, mode: entry.mode });
    if (files.length > MAX_FILES || bytes > MAX_SKILL_BYTES) throw new Error('The upstream skill exceeds the install limit.');
  }
  for (const [key] of paths) {
    const parent = path.posix.dirname(key);
    if (parent !== '.' && paths.get(parent) !== 'tree') throw new Error('The upstream skill has an incomplete directory tree.');
  }
  if (!files.some((file) => file.relative === 'SKILL.md')) throw new Error('The pinned upstream does not contain SKILL.md.');
  return files;
}

function discoverSkills(tree: unknown, repository: string, directory: string): string[] {
  const payload = tree as { truncated?: boolean; tree?: Array<Record<string, unknown>> } | null;
  if (payload?.truncated || !Array.isArray(payload?.tree)) throw new Error('GitHub returned an incomplete repository tree.');
  return [
    ...new Set(
      payload.tree.flatMap((entry) => {
        if (entry.type !== 'blob' || !['100644', '100755'].includes(String(entry.mode)) || typeof entry.path !== 'string') {
          return [];
        }
        if (entry.path === 'SKILL.md') return !directory && isMarketSkillDirectory(marketSkillName(repository, '')) ? [''] : [];
        if (!entry.path.endsWith('/SKILL.md')) return [];
        const skillDir = entry.path.slice(0, -'/SKILL.md'.length);
        if (directory && skillDir !== directory && !skillDir.startsWith(`${directory}/`)) return [];
        return isMarketSkillDirectory(skillDir) ? [skillDir] : [];
      }),
    ),
  ].sort();
}

async function exists(file: string): Promise<boolean> {
  return fs.lstat(file).then(() => true, (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
}

async function listInstalledSkillNames(skillsRoot: string): Promise<Set<string>> {
  try {
    const entries = await fs.readdir(skillsRoot);
    return new Set(entries);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Set();
    throw error;
  }
}

function clampPageSize(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_MARKET_PAGE_SIZE;
  return Math.max(1, Math.min(MAX_MARKET_PAGE_SIZE, Math.floor(raw)));
}

function clampPage(raw: number | undefined, totalPages: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1;
  return Math.max(1, Math.min(totalPages, Math.floor(raw)));
}

function matchesMarketQuery(entry: MarketCatalogEntry, needle: string): boolean {
  if (!needle) return true;
  if (entry.name.toLowerCase().includes(needle)) return true;
  if (entry.repository.toLowerCase().includes(needle)) return true;
  if (entry.directory.toLowerCase().includes(needle)) return true;
  if (entry.description.toLowerCase().includes(needle)) return true;
  if (entry.topics?.some((topic) => topic.toLowerCase().includes(needle))) return true;
  return false;
}

export class SkillMarketService {
  private readonly installing = new Set<string>();
  private readonly trees = new Map<string, Promise<unknown>>();
  private readonly lifetime = new AbortController();
  private readonly cacheFilePath: string | null;
  private upstreamCatalog: MarketCatalogEntry[] | null = null;
  private upstreamFetchedAt = 0;
  private upstreamInFlight: Promise<MarketCatalogEntry[]> | null = null;
  private diskCacheLoaded = false;

  constructor(
    private readonly skillsRoot: string,
    private readonly onInstalled: () => void,
    private readonly fetchOp: typeof fetch = fetch,
    private readonly store?: SkillManagerStore,
    cacheDir?: string,
  ) {
    const trimmed = typeof cacheDir === 'string' ? cacheDir.trim() : '';
    this.cacheFilePath = trimmed && trimmed !== ':memory:' ? path.join(trimmed, DISK_CACHE_FILE) : null;
  }

  dispose() {
    this.lifetime.abort();
  }

  repositories(): MarketRepository[] {
    return this.store?.getState().marketRepositories ?? [];
  }

  private customCatalog(): MarketCatalogEntry[] {
    return this.repositories().flatMap((source) =>
      source.skills.map((directory): MarketCatalogEntry => ({
        id: `${source.id}/${directory}`,
        source: source.id,
        name: marketSkillName(source.repository, directory),
        description: '',
        repository: source.repository,
        revision: source.revision,
        directory,
        requiresAdaptation: true,
      })),
    );
  }

  private async readDiskCache(): Promise<void> {
    if (this.diskCacheLoaded || !this.cacheFilePath) return;
    this.diskCacheLoaded = true;
    try {
      const raw = await fs.readFile(this.cacheFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DiskCatalogCache>;
      if (
        typeof parsed?.fetchedAt === 'number' &&
        Number.isFinite(parsed.fetchedAt) &&
        Array.isArray(parsed.entries) &&
        parsed.entries.length > 0 &&
        Date.now() - parsed.fetchedAt < DISK_CACHE_MAX_AGE_MS
      ) {
        this.upstreamCatalog = parsed.entries;
        this.upstreamFetchedAt = parsed.fetchedAt;
      }
    } catch {
      // Ignore missing or corrupt cache file.
    }
  }

  private async writeDiskCache(entries: MarketCatalogEntry[], fetchedAt: number): Promise<void> {
    if (!this.cacheFilePath) return;
    try {
      await fs.mkdir(path.dirname(this.cacheFilePath), { recursive: true });
      const tmp = `${this.cacheFilePath}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify({ fetchedAt, entries }), 'utf8');
      try {
        await fs.rename(tmp, this.cacheFilePath);
      } catch {
        await fs.writeFile(this.cacheFilePath, JSON.stringify({ fetchedAt, entries }), 'utf8');
        await fs.rm(tmp, { force: true }).catch(() => undefined);
      }
    } catch {
      // Non-fatal cache write failure.
    }
  }

  private async fetchUpstreamCatalog(signal: AbortSignal): Promise<MarketCatalogEntry[]> {
    let lastError: unknown;
    for (const url of AWESOME_DSH_SKILLS_ENDPOINTS) {
      try {
        const response = await this.fetchOp(url, {
          ...(url.includes('api.github.com') ? { headers: { Accept: 'application/vnd.github.raw+json' } } : {}),
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
        });
        const raw = JSON.parse((await readBounded(response, MAX_UPSTREAM_BYTES)).toString('utf8'));
        return parseAwesomeDshSkillsCatalog(raw);
      } catch (error) {
        signal.throwIfAborted();
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Failed to load awesome-dsh-skills upstream catalog.');
  }

  private async loadUpstreamCatalog(refresh = false, requestSignal?: AbortSignal): Promise<MarketCatalogEntry[]> {
    if (!this.upstreamCatalog) {
      await this.readDiskCache();
    }
    const age = Date.now() - this.upstreamFetchedAt;
    if (!refresh && this.upstreamCatalog && age < UPSTREAM_TTL_MS) {
      return this.upstreamCatalog;
    }
    if (!refresh && this.upstreamCatalog && age < DISK_CACHE_MAX_AGE_MS) {
      // Serve warm disk cache immediately and refresh silently in the background.
      if (!this.upstreamInFlight) {
        const bgSignal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(25_000)]);
        const bgTask = this.fetchUpstreamCatalog(bgSignal)
          .then((entries) => {
            const fetchedAt = Date.now();
            this.upstreamCatalog = entries;
            this.upstreamFetchedAt = fetchedAt;
            void this.writeDiskCache(entries, fetchedAt);
            return entries;
          })
          .catch(() => this.upstreamCatalog ?? [])
          .finally(() => {
            if (this.upstreamInFlight === bgTask) this.upstreamInFlight = null;
          });
        this.upstreamInFlight = bgTask;
      }
      return this.upstreamCatalog;
    }
    if (!refresh && this.upstreamInFlight) {
      return this.upstreamInFlight;
    }

    const signal = AbortSignal.any([
      this.lifetime.signal,
      AbortSignal.timeout(25_000),
      ...(requestSignal ? [requestSignal] : []),
    ]);

    const task = this.fetchUpstreamCatalog(signal).then(
      async (entries) => {
        const fetchedAt = Date.now();
        this.upstreamCatalog = entries;
        this.upstreamFetchedAt = fetchedAt;
        await this.writeDiskCache(entries, fetchedAt);
        return entries;
      },
      (error) => {
        if (!refresh && this.upstreamCatalog) return this.upstreamCatalog;
        throw error;
      },
    );

    this.upstreamInFlight = task;
    try {
      return await task;
    } finally {
      if (this.upstreamInFlight === task) this.upstreamInFlight = null;
    }
  }

  async list(options?: { refresh?: boolean; signal?: AbortSignal }): Promise<MarketSkill[]> {
    const [upstream, installedNames] = await Promise.all([
      this.loadUpstreamCatalog(options?.refresh === true, options?.signal),
      listInstalledSkillNames(this.skillsRoot),
    ]);
    const combined = [...upstream, ...this.customCatalog()];
    return combined.map((entry) => ({
      ...entry,
      installed: installedNames.has(entry.name),
    }));
  }

  async listPage(options?: MarketSkillListQuery & { signal?: AbortSignal }): Promise<MarketSkillPageResponse> {
    const sourceFilter = typeof options?.source === 'string' ? options.source.trim() : 'all';
    const needle = typeof options?.query === 'string' ? options.query.trim().toLowerCase() : '';
    const pageSize = clampPageSize(options?.pageSize);

    const needsUpstream = !sourceFilter || sourceFilter === 'all' || sourceFilter === 'awesome-dsh-skills';
    const [upstream, installedNames] = await Promise.all([
      needsUpstream ? this.loadUpstreamCatalog(options?.refresh === true, options?.signal) : Promise.resolve([]),
      listInstalledSkillNames(this.skillsRoot),
    ]);

    const combined = [...upstream, ...this.customCatalog()];
    const filtered = combined.filter((entry) => {
      if (sourceFilter && sourceFilter !== 'all' && entry.source !== sourceFilter) return false;
      return matchesMarketQuery(entry, needle);
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = clampPage(options?.page, totalPages);
    const start = (page - 1) * pageSize;
    const items: MarketSkill[] = filtered.slice(start, start + pageSize).map((entry) => ({
      ...entry,
      installed: installedNames.has(entry.name),
    }));

    return { items, total, page, pageSize, totalPages };
  }

  private async resolveRevision(repository: string, branch: string | undefined, signal: AbortSignal): Promise<string> {
    const candidates = branch
      ? [
          `https://api.github.com/repos/${repository}/commits?sha=${encodeURIComponent(branch)}&per_page=1`,
          `https://api.github.com/repos/${repository}/commits?per_page=1`,
        ]
      : [`https://api.github.com/repos/${repository}/commits?per_page=1`];

    let lastError: unknown;
    for (const url of candidates) {
      try {
        const response = await this.fetchOp(url, { redirect: 'error', signal });
        const commits = JSON.parse((await readBounded(response, 512 * 1024)).toString('utf8')) as Array<{ sha?: string }>;
        const revision = commits[0]?.sha;
        if (revision && /^[a-f0-9]{40}$/.test(revision)) return revision;
        lastError = new Error('Could not resolve the repository’s default branch.');
      } catch (error) {
        signal.throwIfAborted();
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Could not resolve the repository’s default branch.');
  }

  async addRepository(input: string, folder: string, requestSignal?: AbortSignal): Promise<MarketRepository> {
    if (!this.store) throw new Error('Custom skill sources are not available.');
    const repository = githubRepository(input);
    const directory = repositoryDirectory(folder);
    if (!repository || directory === undefined) {
      throw new Error('Enter a public GitHub repository and an optional relative skill folder.');
    }
    const id = repositorySourceId(repository, directory);
    if (this.repositories().some((source) => source.id === id)) throw new Error('This market source already exists.');
    if (this.repositories().length >= MAX_MARKET_SOURCES) throw new Error('The custom market source limit has been reached.');
    const signal = AbortSignal.any([
      this.lifetime.signal,
      AbortSignal.timeout(15_000),
      ...(requestSignal ? [requestSignal] : []),
    ]);
    const revision = await this.resolveRevision(repository, undefined, signal);
    const skills = discoverSkills(await this.tree({ repository, revision }, signal), repository, directory);
    if (!skills.length) throw new Error('No supported SKILL.md directories found in this repository or folder.');
    if (skills.length > MAX_SOURCE_SKILLS) throw new Error('Too many skills in this repository. Enter a narrower skill folder.');
    const source = { id, repository, directory, revision, skills };
    signal.throwIfAborted();
    this.store.update((state) => {
      if (state.marketRepositories.some((existing) => existing.id === id)) throw new Error('This market source already exists.');
      if (state.marketRepositories.length >= MAX_MARKET_SOURCES) throw new Error('The custom market source limit has been reached.');
      return { ...state, marketRepositories: [...state.marketRepositories, source] };
    });
    return source;
  }

  removeRepository(id: string): void {
    this.store?.update((state) => ({
      ...state,
      marketRepositories: state.marketRepositories.filter((source) => source.id !== id),
    }));
  }

  private async tree(entry: { repository: string; revision: string }, signal: AbortSignal): Promise<unknown> {
    const key = `${entry.repository}/${entry.revision}`;
    const cached = this.trees.get(key);
    if (cached) return cached;
    const pending = (async () => {
      const response = await this.fetchOp(`https://api.github.com/repos/${entry.repository}/git/trees/${entry.revision}?recursive=1`, {
        redirect: 'error',
        signal,
      });
      return JSON.parse((await readBounded(response, MAX_TREE_BYTES)).toString('utf8'));
    })();
    if (this.trees.size >= 16) this.trees.delete(this.trees.keys().next().value!);
    this.trees.set(key, pending);
    try {
      return await pending;
    } catch (error) {
      if (this.trees.get(key) === pending) this.trees.delete(key);
      throw error;
    }
  }

  private async download(
    entry: { repository: string; revision: string },
    file: BlobEntry,
    signal: AbortSignal,
  ): Promise<Buffer> {
    const encodedPath = file.upstream.split('/').map(encodeURIComponent).join('/');
    const endpoints = [
      `https://cdn.jsdelivr.net/gh/${entry.repository}@${entry.revision}/${encodedPath}`,
      `https://raw.githubusercontent.com/${entry.repository}/${entry.revision}/${encodedPath}`,
      `https://api.github.com/repos/${entry.repository}/contents/${encodedPath}?ref=${entry.revision}`,
    ];
    for (const [index, url] of endpoints.entries()) {
      try {
        const response = await this.fetchOp(url, {
          ...(url.includes('api.github.com') ? { headers: { Accept: 'application/vnd.github.raw+json' } } : {}),
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(7_500)]),
        });
        const bytes = await readBounded(response, file.size);
        const digest = createHash('sha1').update(`blob ${bytes.length}\u0000`).update(bytes).digest('hex');
        if (bytes.length !== file.size || digest !== file.sha) throw new Error('GitHub file integrity check failed.');
        return bytes;
      } catch (error) {
        signal.throwIfAborted();
        if (index === endpoints.length - 1) throw error;
      }
    }
    throw new Error('No upstream download endpoint is available.');
  }

  async install(id: string, requestSignal?: AbortSignal): Promise<{ name: string }> {
    let entry =
      this.customCatalog().find((candidate) => candidate.id === id) ??
      this.upstreamCatalog?.find((candidate) => candidate.id === id);

    if (!entry && id.startsWith('awesome-dsh-skills:') && this.upstreamCatalog === null) {
      const upstream = await this.loadUpstreamCatalog(false, requestSignal);
      entry = upstream.find((candidate) => candidate.id === id);
    }

    if (!entry) throw new Error('Unknown skill market entry.');
    if (this.installing.size > 0) throw new Error('A skill market installation is already in progress.');

    const signal = AbortSignal.any([
      this.lifetime.signal,
      AbortSignal.timeout(120_000),
      ...(requestSignal ? [requestSignal] : []),
    ]);
    signal.throwIfAborted();

    this.installing.add(entry.id);
    try {
      if (entry.directory !== '' && (await exists(path.join(this.skillsRoot, entry.name)))) {
        throw new Error(`A global skill named "${entry.name}" already exists.`);
      }

      const revision = entry.revision || (await this.resolveRevision(entry.repository, entry.branch, signal));
      const pinned = { repository: entry.repository, revision };
      const files = manifestFor(await this.tree(pinned, signal), entry.directory);
      const queue = [...files];
      const downloaded = new Map<string, Buffer>();
      const transfers = new AbortController();
      const transferSignal = AbortSignal.any([signal, transfers.signal]);
      try {
        await Promise.all(
          Array.from({ length: Math.min(queue.length, 8) }, async () => {
            for (let file = queue.shift(); file; file = queue.shift()) {
              transferSignal.throwIfAborted();
              downloaded.set(file.relative, await this.download(pinned, file, transferSignal));
            }
          }),
        );
      } finally {
        transfers.abort();
      }

      const skill = parseSkillDocument(downloaded.get('SKILL.md')!.toString('utf8'));
      if (!skill.ok || skill.name.length > 64) {
        throw new Error(skill.ok ? 'The upstream skill name is too long.' : `Invalid upstream SKILL.md: ${skill.message}`);
      }
      if (entry.directory !== '' && skill.name !== entry.name) {
        throw new Error('The upstream SKILL.md does not match the market entry.');
      }

      const targetName = entry.directory === '' ? skill.name : entry.name;
      if (await exists(path.join(this.skillsRoot, targetName))) {
        throw new Error(`A global skill named "${targetName}" already exists.`);
      }

      await fs.mkdir(this.skillsRoot, { recursive: true });
      const rootInfo = await fs.lstat(this.skillsRoot);
      if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
        throw new Error('The global skill root is not an ordinary directory.');
      }
      const root = await fs.realpath(this.skillsRoot);
      const stage = await fs.mkdtemp(path.join(root, '.market-'));
      const target = path.join(root, targetName);
      try {
        for (const file of files) {
          signal.throwIfAborted();
          const destination = path.join(stage, ...file.relative.split('/'));
          await fs.mkdir(path.dirname(destination), { recursive: true });
          await fs.writeFile(destination, downloaded.get(file.relative)!, {
            flag: 'wx',
            mode: file.mode === '100755' ? 0o755 : 0o644,
          });
        }
        signal.throwIfAborted();
        if (await exists(target)) throw new Error(`A global skill named "${targetName}" already exists.`);
        await fs.rename(stage, target);
      } finally {
        await fs.rm(stage, { recursive: true, force: true });
      }
      this.onInstalled();
      return { name: targetName };
    } finally {
      this.installing.delete(entry.id);
    }
  }
}
