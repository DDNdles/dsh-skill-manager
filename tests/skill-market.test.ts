import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SkillMarketService } from '../src/host/skill-market.js';
import { SkillManagerStore } from '../src/host/store.js';
import { isMissingMarketEndpoint, unwrapRemote } from '../src/client/rpc.js';

const folder = 'skills/doc-coauthoring';
const markdown = '---\nname: doc-coauthoring\ndescription: Write docs together.\n---\n# Start here\n';
const reference = 'Upstream example.';

function blob(relative: string, content: string, mode = '100644') {
  const size = Buffer.byteLength(content);
  const sha = createHash('sha1').update(`blob ${size}`).update(Buffer.from([0])).update(content).digest('hex');
  return { path: `${folder}/${relative}`, size, sha, type: 'blob', mode };
}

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

  function fixture(entries: unknown[], corrupt = false) {
    return vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.includes('/git/trees/')) return Response.json({ truncated: false, tree: entries });
      if (url.hostname === 'raw.githubusercontent.com') return new Response('unavailable', { status: 503 });
      if (url.pathname.endsWith('/SKILL.md')) return new Response(corrupt ? markdown.replace('Start', 'Other') : markdown);
      return new Response(reference);
    });
  }

  const manifest = [
    blob('SKILL.md', markdown),
    { path: `${folder}/references`, mode: '040000', type: 'tree' },
    blob('references/guide.md', reference),
  ];

  test('recognizes the old-host response without treating authorization or download errors as a version mismatch', () => {
    const response = (code: string, message: string) => {
      try {
        unwrapRemote({ ok: false, error: { code, message } });
      } catch (error) {
        return error;
      }
    };
    expect(isMissingMarketEndpoint(response(
      'skill-manager/invalid', 'Unknown dshSkillManager endpoint "listMarketSkills".',
    ), 'listMarketSkills')).toBe(true);
    expect(isMissingMarketEndpoint(response('skill-manager/unauthorized', 'Owner required.'), 'listMarketSkills')).toBe(false);
    expect(isMissingMarketEndpoint(response('skill-manager/error', 'GitHub returned HTTP 503.'), 'installMarketSkill')).toBe(false);
  });

  test('persists a scoped GitHub source, installs from its pinned commit, and leaves the skill installed on removal', async () => {
    const skillsRoot = path.join(root, 'installed');
    const dataDir = path.join(root, 'data');
    const revision = 'a'.repeat(40);
    const fetchOp = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/commits')) return Response.json([{ sha: revision }]);
      if (url.pathname.endsWith(`/git/trees/${revision}`)) {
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
    expect(source).toMatchObject({ repository: 'org/skills', revision, skills: [folder] });
    expect(notify).not.toHaveBeenCalled();
    await expect(fs.stat(skillsRoot)).rejects.toMatchObject({ code: 'ENOENT' });

    const restored = new SkillMarketService(skillsRoot, notify, fetchOp, new SkillManagerStore(dataDir));
    expect(restored.repositories()).toEqual([source]);
    const selected = (await restored.list()).filter((item) => item.source === source.id);
    expect(selected).toHaveLength(1);
    await expect(restored.install(selected[0].id)).resolves.toEqual({ name: 'doc-coauthoring' });
    expect(fetchOp.mock.calls.slice(2).every(([url]) => String(url).includes(revision))).toBe(true);
    restored.removeRepository(source.id);
    expect(new SkillManagerStore(dataDir).getState().marketRepositories).toEqual([]);
    expect(await fs.readFile(path.join(skillsRoot, 'doc-coauthoring', 'SKILL.md'), 'utf8')).toBe(markdown);
  });

  test('discovers a single skill repository with SKILL.md at its root', async () => {
    const revision = 'b'.repeat(40);
    const fetchOp = vi.fn<typeof fetch>(async (input) => {
      if (new URL(String(input)).pathname.endsWith('/commits')) return Response.json([{ sha: revision }]);
      return Response.json({ tree: [{ ...manifest[0], path: 'SKILL.md' }] });
    });
    const service = new SkillMarketService(root, notify, fetchOp, new SkillManagerStore(':memory:'));
    const source = await service.addRepository('org/doc-coauthoring', '');
    expect(source.skills).toEqual(['']);
    expect((await service.list()).find((item) => item.source === source.id)?.name).toBe('doc-coauthoring');
  });

  test('lists only the two curated sources offline and installs a complete pinned directory once', async () => {
    const fetchOp = fixture(manifest);
    const service = new SkillMarketService(root, notify, fetchOp);
    const catalog = await service.list();
    expect(new Set(catalog.map((item) => item.repository))).toEqual(new Set(['anthropics/skills', 'openai/plugins']));
    expect(fetchOp).not.toHaveBeenCalled();
    await expect(service.install('https://example.com/custom')).rejects.toThrow('Unknown');
    expect(fetchOp).not.toHaveBeenCalled();

    const item = catalog.find((skill) => skill.id === 'anthropic:doc-coauthoring')!;
    await expect(service.install(item.id)).resolves.toEqual({ name: item.name });
    expect(fetchOp.mock.calls.every(([input]) => String(input).includes(item.revision))).toBe(true);
    expect(await fs.readFile(path.join(root, item.name, 'references', 'guide.md'), 'utf8')).toBe(reference);
    expect(await fs.readdir(root)).toEqual([item.name]);
    expect((await service.list()).find((skill) => skill.id === item.id)?.installed).toBe(true);
    await expect(service.install(item.id)).rejects.toThrow('already exists');
    expect(await fs.readFile(path.join(root, item.name, 'SKILL.md'), 'utf8')).toBe(markdown);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['traversal', [...manifest, blob('../outside', 'no')], false],
    ['symlink', [...manifest, blob('link', 'no', '120000')], false],
    ['corrupt download', manifest, true],
  ])('rejects %s without creating an installed directory', async (_label, tree, corrupt) => {
    const service = new SkillMarketService(root, notify, fixture(tree, corrupt));
    await expect(service.install('anthropic:doc-coauthoring')).rejects.toThrow();
    expect(await fs.readdir(root)).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });
});
