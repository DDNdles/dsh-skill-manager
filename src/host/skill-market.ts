import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseSkillDocument } from '../core/frontmatter.js';
import type { MarketSkill, MarketSource } from '../core/market.js';

const SOURCES = {
  anthropic: { repository: 'anthropics/skills', revision: 'c82f95bc9d46711013adb11f692bcd915f559ce0' },
  openai: { repository: 'openai/plugins', revision: '31d70cc1dabdeb08f4e12e9b2209de4d262e7f96' },
} satisfies Record<MarketSource, { repository: string; revision: string }>;

const PICKS = [
  ['anthropic', 'skills/doc-coauthoring', 'Structured co-writing and review for documentation, proposals, and technical specs.', false],
  ['anthropic', 'skills/pdf', 'Read, create, and process PDFs with command-line and Python tools.', false],
  ['anthropic', 'skills/skill-creator', 'Create skills and evaluate their quality. Some evaluation steps use Claude tooling.', true],
  ['openai', 'plugins/build-web-apps/skills/react-best-practices', 'React and Next.js performance rules from Vercel Engineering.', false],
  ['openai', 'plugins/build-web-apps/skills/frontend-testing-debugging', 'Visual QA and browser-based debugging; adapt the browser tooling to DSH.', true],
  ['openai', 'plugins/build-web-data-visualization/skills/reports-pdfs-and-slide-automation', 'Lay out reports, package charts, and automate PDF or slide exports.', true],
] as const;

const CATALOG = PICKS.map(([source, directory, description, requiresAdaptation]) => {
  const name = path.posix.basename(directory);
  return { id: `${source}:${name}`, source, name, directory, description, requiresAdaptation, ...SOURCES[source] };
});

const MAX_TREE_BYTES = 8 * 1024 * 1024;
const MAX_SKILL_BYTES = 8 * 1024 * 1024;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 256;

type CatalogEntry = (typeof CATALOG)[number];
type BlobEntry = { relative: string; upstream: string; size: number; sha: string; mode: string };

async function readBounded(response: Response, maxBytes: number): Promise<Buffer> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`GitHub returned HTTP ${response.status}.`);
  }
  if (!response.body) throw new Error('GitHub returned an empty response.');
  const reader = response.body.getReader();
  const buffers: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(buffers, length);
      length += value.length;
      if (length > maxBytes) throw new Error('GitHub response exceeds the download limit.');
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
    !/[<>:"\\|?*\u0000-\u001f]|[. ]$/.test(part) &&
    !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part),
  );
}

function manifestFor(tree: unknown, directory: string): BlobEntry[] {
  const payload = tree as { truncated?: boolean; tree?: unknown[] } | null;
  if (payload?.truncated || !Array.isArray(payload?.tree)) throw new Error('GitHub returned an incomplete skill tree.');
  const prefix = `${directory}/`;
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
      typeof entry.sha !== 'string' || !/^[a-f0-9]{40}$/.test(entry.sha) ||
      typeof entry.size !== 'number' || !Number.isSafeInteger(entry.size) ||
      entry.size < 0 || entry.size > MAX_FILE_BYTES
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

async function exists(file: string): Promise<boolean> {
  return fs.lstat(file).then(() => true, (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
}

export class SkillMarketService {
  private readonly installing = new Set<string>();
  private readonly trees = new Map<MarketSource, Promise<unknown>>();
  private readonly lifetime = new AbortController();

  constructor(
    private readonly skillsRoot: string,
    private readonly onInstalled: () => void,
    private readonly fetchOp: typeof fetch = fetch,
  ) {}

  dispose() {
    this.lifetime.abort();
  }

  async list(): Promise<MarketSkill[]> {
    return Promise.all(CATALOG.map(async (entry) => ({
      ...entry,
      installed: await exists(path.join(this.skillsRoot, entry.name)),
    })));
  }

  private async tree(entry: CatalogEntry, signal: AbortSignal): Promise<unknown> {
    const cached = this.trees.get(entry.source);
    if (cached) return cached;
    const pending = (async () => {
      const response = await this.fetchOp(`https://api.github.com/repos/${entry.repository}/git/trees/${entry.revision}?recursive=1`, {
        redirect: 'error',
        signal,
      });
      return JSON.parse((await readBounded(response, MAX_TREE_BYTES)).toString('utf8'));
    })();
    this.trees.set(entry.source, pending);
    try {
      return await pending;
    } catch (error) {
      this.trees.delete(entry.source);
      throw error;
    }
  }

  private async download(entry: CatalogEntry, file: BlobEntry, signal: AbortSignal): Promise<Buffer> {
    const encodedPath = file.upstream.split('/').map(encodeURIComponent).join('/');
    const endpoints = [
      `https://raw.githubusercontent.com/${entry.repository}/${entry.revision}/${encodedPath}`,
      `https://api.github.com/repos/${entry.repository}/contents/${encodedPath}?ref=${entry.revision}`,
    ];
    for (const [index, url] of endpoints.entries()) {
      try {
        const response = await this.fetchOp(url, {
          headers: { Accept: 'application/vnd.github.raw+json' },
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
    const entry = CATALOG.find((candidate) => candidate.id === id);
    if (!entry) throw new Error('Unknown skill market entry.');
    if (this.installing.size > 0) throw new Error('A skill market installation is already in progress.');
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(120_000), ...(requestSignal ? [requestSignal] : [])]);
    signal.throwIfAborted();
    const installedPath = path.join(this.skillsRoot, entry.name);
    this.installing.add(entry.name);
    try {
      if (await exists(installedPath)) throw new Error(`A global skill named "${entry.name}" already exists.`);
      const files = manifestFor(await this.tree(entry, signal), entry.directory);
      const queue = [...files];
      const downloaded = new Map<string, Buffer>();
      const transfers = new AbortController();
      const transferSignal = AbortSignal.any([signal, transfers.signal]);
      try {
        await Promise.all(Array.from({ length: Math.min(queue.length, 8) }, async () => {
          for (let file = queue.shift(); file; file = queue.shift()) {
            transferSignal.throwIfAborted();
            downloaded.set(file.relative, await this.download(entry, file, transferSignal));
          }
        }));
      } finally {
        transfers.abort();
      }
      const skill = parseSkillDocument(downloaded.get('SKILL.md')!.toString('utf8'));
      if (!skill.ok || skill.name !== entry.name) throw new Error('The upstream SKILL.md does not match the market entry.');
      await fs.mkdir(this.skillsRoot, { recursive: true });
      const rootInfo = await fs.lstat(this.skillsRoot);
      if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('The global skill root is not an ordinary directory.');
      const root = await fs.realpath(this.skillsRoot);
      const stage = await fs.mkdtemp(path.join(root, '.market-'));
      const target = path.join(root, entry.name);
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
        if (await exists(target)) throw new Error(`A global skill named "${entry.name}" already exists.`);
        await fs.rename(stage, target);
      } finally {
        await fs.rm(stage, { recursive: true, force: true });
      }
      this.onInstalled();
      return { name: entry.name };
    } finally {
      this.installing.delete(entry.name);
    }
  }
}
