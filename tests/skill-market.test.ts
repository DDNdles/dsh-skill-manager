import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { parseAwesomeDshSkillsCatalog } from '../src/core/market.js';
import { SkillMarketService } from '../src/host/skill-market.js';
import { SkillManagerStore } from '../src/host/store.js';
import { isMissingMarketEndpoint, unwrapRemote } from '../src/client/rpc.js';

const folder = 'skills/doc-coauthoring';
const markdown = '---\nname: doc-coauthoring\ndescription: Write docs together.\n---\n# Start here\n';
const rootMarkdown = '---\nname: huashu-nuwa\ndescription: Distill how anyone thinks.\n---\n# Nuwa\n';
const reference = 'Upstream example.';
const revisionA = 'a'.repeat(40);
const revisionB = 'b'.repeat(40);

function blob(relative: string, content: string, mode = '100644', base = folder) {
  const size = Buffer.byteLength(content);
  const sha = createHash('sha1').update(`blob ${size}`).update(Buffer.from([0])).update(content).digest('hex');
  return { path: base ? `${base}/${relative}` : relative, size, sha, type: 'blob', mode };
}

const sampleAwesomeCatalog = [
  {
    repo: 'unverified/skip-me',
    description: 'Should be skipped',
    stars: 99999,
    default_branch: 'main',
    verified: 'no',
    skill_files: ['SKILL.md'],
  },
  {
    repo: 'demo/doc-pack',
    description: 'Write docs together.',
    stars: 420,
    topics: ['dsh-skill', 'docs'],
    default_branch: 'main',
    verified: 'yes',
    skill_files: ['skills/doc-coauthoring/SKILL.md', 'skills/Invalid_Name/SKILL.md'],
  },
  {
    repo: 'alchaincyf/nuwa-skill',
    description: 'Distill how anyone thinks.',
    stars: 40251,
    topics: ['deepseek-harness'],
    default_branch: 'master',
    verified: 'yes',
    skill_files: ['SKILL.md'],
  },
];

describe('skill market', () => {
  let root: string;
  const notify = vi.fn();

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsm-market-test-'));
    notify.mockClear();
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const manifest = [
    blob('SKILL.md', markdown),
    { path: `${folder}/references`, mode: '040000', type: 'tree' },
    blob('references/guide.md', reference),
  ];

  function upstreamFixture(entries: unknown[], corrupt = false) {
    return vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/data/skills.json')) {
        if (url.hostname === 'cdn.jsdelivr.net') return new Response('mirror down', { status: 503 });
        return Response.json(sampleAwesomeCatalog);
      }
      if (url.pathname.endsWith('/commits')) return Response.json([{ sha: revisionA }]);
      if (url.pathname.includes('/git/trees/')) return Response.json({ truncated: false, tree: entries });
      if (url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'raw.githubusercontent.com') {
        return new Response('unavailable', { status: 503 });
      }
      if (url.pathname.endsWith('/SKILL.md')) {
        const body = url.pathname.includes('alchaincyf/nuwa-skill') ? rootMarkdown : markdown;
        return new Response(corrupt ? body.replace('Start', 'Other') : body);
      }
      return new Response(reference);
    });
  }

  test('parses awesome-dsh-skills catalog, filters verified entries, and sorts by stars descending', () => {
    const parsed = parseAwesomeDshSkillsCatalog(sampleAwesomeCatalog);
    expect(parsed.map((item) => item.id)).toEqual([
      'awesome-dsh-skills:alchaincyf/nuwa-skill/',
      'awesome-dsh-skills:demo/doc-pack/skills/doc-coauthoring',
    ]);
    expect(parsed[0]).toMatchObject({
      source: 'awesome-dsh-skills',
      name: 'nuwa-skill',
      branch: 'master',
      stars: 40251,
      directory: '',
      requiresAdaptation: false,
    });
    expect(parsed[1]).toMatchObject({
      source: 'awesome-dsh-skills',
      name: 'doc-coauthoring',
      branch: 'main',
      stars: 420,
      directory: 'skills/doc-coauthoring',
    });
  });

  test('recognizes the old-host response without treating authorization or download errors as a version mismatch', () => {
    const response = (code: string, message: string) => {
      try {
        unwrapRemote({ ok: false, error: { code, message } });
      } catch (error) {
        return error;
      }
    };
    expect(
      isMissingMarketEndpoint(
        response('skill-manager/invalid', 'Unknown dshSkillManager endpoint "listMarketSkills".'),
        'listMarketSkills',
      ),
    ).toBe(true);
    expect(isMissingMarketEndpoint(response('skill-manager/unauthorized', 'Owner required.'), 'listMarketSkills')).toBe(false);
    expect(isMissingMarketEndpoint(response('skill-manager/error', 'Upstream returned HTTP 503.'), 'installMarketSkill')).toBe(false);
  });

  test('loads awesome-dsh-skills with fallback, caches catalog, and pins commit SHA at install time', async () => {
    const fetchOp = upstreamFixture(manifest);
    const service = new SkillMarketService(root, notify, fetchOp);

    const catalog = await service.list();
    expect(catalog.every((item) => item.source === 'awesome-dsh-skills')).toBe(true);
    expect(catalog.map((item) => item.name)).toEqual(['nuwa-skill', 'doc-coauthoring']);
    const callsAfterFirstList = fetchOp.mock.calls.length;

    // Second list uses in-memory cache without re-fetching upstream
    await service.list();
    expect(fetchOp.mock.calls.length).toBe(callsAfterFirstList);

    // Server-side pagination slices cleanly and supports query filtering
    const page1 = await service.listPage({ page: 1, pageSize: 1 });
    expect(page1).toMatchObject({ total: 2, page: 1, pageSize: 1, totalPages: 2 });
    expect(page1.items.map((item) => item.name)).toEqual(['nuwa-skill']);

    const page2 = await service.listPage({ page: 2, pageSize: 1 });
    expect(page2).toMatchObject({ total: 2, page: 2, pageSize: 1, totalPages: 2 });
    expect(page2.items.map((item) => item.name)).toEqual(['doc-coauthoring']);

    const filtered = await service.listPage({ page: 1, pageSize: 20, query: 'nuwa' });
    expect(filtered.total).toBe(1);
    expect(filtered.items[0]?.name).toBe('nuwa-skill');

    await expect(service.install('https://example.com/custom')).rejects.toThrow('Unknown');

    const item = catalog.find((skill) => skill.id === 'awesome-dsh-skills:demo/doc-pack/skills/doc-coauthoring')!;
    await expect(service.install(item.id)).resolves.toEqual({ name: 'doc-coauthoring' });
    expect(await fs.readFile(path.join(root, 'doc-coauthoring', 'references', 'guide.md'), 'utf8')).toBe(reference);
    expect(await fs.readdir(root)).toEqual(['doc-coauthoring']);
    expect((await service.list()).find((skill) => skill.id === item.id)?.installed).toBe(true);
    await expect(service.install(item.id)).rejects.toThrow('already exists');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test('installs root SKILL.md from awesome-dsh-skills using validated frontmatter name', async () => {
    const rootTree = [blob('SKILL.md', rootMarkdown, '100644', '')];
    const fetchOp = upstreamFixture(rootTree);
    const service = new SkillMarketService(root, notify, fetchOp);

    await service.list();
    await expect(service.install('awesome-dsh-skills:alchaincyf/nuwa-skill/')).resolves.toEqual({ name: 'huashu-nuwa' });
    expect(await fs.readFile(path.join(root, 'huashu-nuwa', 'SKILL.md'), 'utf8')).toBe(rootMarkdown);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test('persists a scoped custom GitHub source, installs from its pinned commit, and leaves the skill installed on removal', async () => {
    const skillsRoot = path.join(root, 'installed');
    const dataDir = path.join(root, 'data');
    const fetchOp = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/data/skills.json')) return Response.json([]);
      if (url.pathname.endsWith('/commits')) return Response.json([{ sha: revisionA }]);
      if (url.pathname.endsWith(`/git/trees/${revisionA}`)) {
        return Response.json({ tree: [...manifest, { ...manifest[0], path: 'elsewhere/test-skill/SKILL.md' }] });
      }
      if (url.pathname.endsWith('/SKILL.md')) return new Response(markdown);
      return new Response(reference);
    });

    const first = new SkillMarketService(skillsRoot, notify, fetchOp, new SkillManagerStore(dataDir));
    await expect(first.addRepository('https://other.example/org/skills', '')).rejects.toThrow('public GitHub');
    await expect(first.addRepository('org/skills', '../skills')).rejects.toThrow('relative skill folder');
    expect(fetchOp).not.toHaveBeenCalled();

    const source = await first.addRepository('https://github.com/Org/Skills.git', 'skills');
    expect(source).toMatchObject({ repository: 'org/skills', revision: revisionA, skills: [folder] });
    expect(notify).not.toHaveBeenCalled();
    await expect(fs.stat(skillsRoot)).rejects.toMatchObject({ code: 'ENOENT' });

    const restored = new SkillMarketService(skillsRoot, notify, fetchOp, new SkillManagerStore(dataDir));
    expect(restored.repositories()).toEqual([source]);
    const selected = (await restored.list()).filter((item) => item.source === source.id);
    expect(selected).toHaveLength(1);
    await expect(restored.install(selected[0].id)).resolves.toEqual({ name: 'doc-coauthoring' });
    restored.removeRepository(source.id);
    expect(new SkillManagerStore(dataDir).getState().marketRepositories).toEqual([]);
    expect(await fs.readFile(path.join(skillsRoot, 'doc-coauthoring', 'SKILL.md'), 'utf8')).toBe(markdown);
  });

  test('discovers a single skill repository with SKILL.md at its root', async () => {
    const fetchOp = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/data/skills.json')) return Response.json([]);
      if (url.pathname.endsWith('/commits')) return Response.json([{ sha: revisionB }]);
      return Response.json({ tree: [{ ...manifest[0], path: 'SKILL.md' }] });
    });
    const service = new SkillMarketService(root, notify, fetchOp, new SkillManagerStore(':memory:'));
    const source = await service.addRepository('org/doc-coauthoring', '');
    expect(source.skills).toEqual(['']);
    expect((await service.list()).find((item) => item.source === source.id)?.name).toBe('doc-coauthoring');
  });

  test('persists upstream catalog to disk cache for instant reload', async () => {
    const cacheDir = path.join(root, 'cache');
    const firstFetch = upstreamFixture(manifest);
    const first = new SkillMarketService(root, notify, firstFetch, undefined, cacheDir);
    const initial = await first.listPage({ page: 1, pageSize: 20 });
    expect(initial.total).toBe(2);

    const offlineFetch = vi.fn<typeof fetch>(async () => {
      throw new Error('network unavailable');
    });
    const second = new SkillMarketService(root, notify, offlineFetch, undefined, cacheDir);
    const cached = await second.listPage({ page: 1, pageSize: 1 });
    expect(cached).toMatchObject({ total: 2, page: 1, pageSize: 1, totalPages: 2 });
    expect(cached.items[0]?.name).toBe('nuwa-skill');
    expect(offlineFetch).not.toHaveBeenCalled();
  });

  test.each([
    ['traversal', [...manifest, blob('../outside', 'no')], false],
    ['symlink', [...manifest, blob('link', 'no', '120000')], false],
    ['corrupt download', manifest, true],
  ])('rejects %s without creating an installed directory', async (_label, tree, corrupt) => {
    const service = new SkillMarketService(root, notify, upstreamFixture(tree, corrupt));
    await expect(service.install('awesome-dsh-skills:demo/doc-pack/skills/doc-coauthoring')).rejects.toThrow();
    expect(await fs.readdir(root)).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });
});
