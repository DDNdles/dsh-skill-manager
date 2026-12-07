import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SkillManagerStore } from '../src/host/store.js';
import { SkillManagerService } from '../src/host/skill-manager.js';

interface FakeSkill {
  name: string;
  description: string;
  providerId: string;
  path?: string;
  resourceBase?: { kind: 'directory'; path: string };
}

function createFakeSkillsCtx(
  initialSkills: () => FakeSkill[],
  workspaces: Array<{ workspaceId: string; title: string; cwd: string; projectRoot?: string }> = [],
) {
  let invalidateCount = 0;
  let activeCwd = '';
  let activeProjectRoot = '';

  const skillsService = {
    registerProvider(factory: (control: { invalidate: () => void }) => unknown) {
      factory({
        invalidate() {
          invalidateCount += 1;
        },
      });
      return () => undefined;
    },
    async list(_options?: { cwd?: string }) {
      return initialSkills();
    },
    async snapshot(_options?: { cwd?: string }) {
      return { version: invalidateCount + 1, skills: initialSkills(), complete: true };
    },
    async get(name: string, _options?: { cwd?: string }) {
      return initialSkills().find((s) => s.name === name);
    },
  };

  const ctx = {
    skills: skillsService,
    workspaceRegistry: {
      list() {
        return workspaces.map((w) => ({
          workspaceId: w.workspaceId,
          title: w.title,
          cwd: w.cwd,
          projectRoot: w.projectRoot ?? w.cwd,
          updatedAt: Date.now(),
        }));
      },
    },
    get(serviceName: string) {
      if (serviceName === 'skills') return skillsService;
      if (serviceName === 'workspaceRegistry') return ctx.workspaceRegistry;
      if (serviceName === 'agentWorkdir') {
        return activeCwd ? { cwd: activeCwd, projectRoot: activeProjectRoot || activeCwd } : undefined;
      }
      return undefined;
    },
    setActiveWorkdir(cwd: string, projectRoot?: string) {
      activeCwd = cwd;
      activeProjectRoot = projectRoot ?? cwd;
    },
    getInvalidateCount() {
      return invalidateCount;
    },
  };

  return ctx;
}

describe('SkillManagerService end-to-end filesystem, workspace isolation, and symlink safety', () => {
  let tmpRoot: string;
  let dshHome: string;
  let agentsHome: string;
  let repoA: string;
  let repoB: string;
  let externalTarget: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'dsm-skills-test-'));
    dshHome = path.join(tmpRoot, 'dsh-home');
    agentsHome = path.join(tmpRoot, 'agents-home');
    repoA = path.join(tmpRoot, 'repo-a');
    repoB = path.join(tmpRoot, 'repo-b');
    externalTarget = path.join(tmpRoot, 'external-magpie-skill');

    await fs.mkdir(path.join(dshHome, 'skills', 'alpha-global'), { recursive: true });
    await fs.mkdir(path.join(agentsHome, 'skills', 'beta-agents'), { recursive: true });
    await fs.mkdir(path.join(repoA, '.dsh', 'skills', 'repo-a-only'), { recursive: true });
    await fs.mkdir(path.join(repoA, '.dsh', 'skills', 'broken-skill'), { recursive: true });
    await fs.mkdir(path.join(repoB, '.dsh', 'skills'), { recursive: true });
    await fs.mkdir(externalTarget, { recursive: true });

    await fs.writeFile(
      path.join(dshHome, 'skills', 'alpha-global', 'SKILL.md'),
      '---\nname: alpha-global\ndescription: Global alpha skill\n---\n# Alpha\nUse globally.\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(agentsHome, 'skills', 'beta-agents', 'SKILL.md'),
      '---\nname: beta-agents\ndescription: Cross-agent beta skill\n---\n# Beta\nShared skill.\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(repoA, '.dsh', 'skills', 'repo-a-only', 'SKILL.md'),
      '---\nname: repo-a-only\ndescription: Repo A specific skill\n---\n# Repo A\nOnly for Repo A.\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(repoA, '.dsh', 'skills', 'broken-skill', 'SKILL.md'),
      '---\nname: Bad Name!\n---\nMissing description and bad name.\n',
      'utf8',
    );

    // Real target directory behind a symlink/junction (mirrors ~/.dsh/skills/* -> ~/.config/magpie/*)
    await fs.writeFile(
      path.join(externalTarget, 'SKILL.md'),
      '---\nname: linked-magpie\ndescription: Linked external skill\n---\n# Linked\nDo not delete target!\n',
      'utf8',
    );
    await fs.writeFile(path.join(externalTarget, 'KEEP_ME.txt'), 'precious-user-data', 'utf8');
    await fs.symlink(
      externalTarget,
      path.join(dshHome, 'skills', 'linked-magpie'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  test('lists global + workspace skills, flags malformed skills, and enforces per-workspace overrides on ctx.skills', async () => {
    const runtimeSkills: FakeSkill[] = [
      {
        name: 'alpha-global',
        description: 'Global alpha skill',
        providerId: 'skill-filesystem',
        path: path.join(dshHome, 'skills', 'alpha-global', 'SKILL.md'),
        resourceBase: { kind: 'directory', path: path.join(dshHome, 'skills', 'alpha-global') },
      },
      {
        name: 'beta-agents',
        description: 'Cross-agent beta skill',
        providerId: 'skill-filesystem',
        path: path.join(agentsHome, 'skills', 'beta-agents', 'SKILL.md'),
        resourceBase: { kind: 'directory', path: path.join(agentsHome, 'skills', 'beta-agents') },
      },
      {
        name: 'linked-magpie',
        description: 'Linked external skill',
        providerId: 'skill-filesystem',
        path: path.join(externalTarget, 'SKILL.md'),
        resourceBase: { kind: 'directory', path: path.join(dshHome, 'skills', 'linked-magpie') },
      },
      {
        name: 'office-docx',
        description: 'Built-in office skill',
        providerId: 'dsh-skill-office',
      },
    ];

    const ctx = createFakeSkillsCtx(() => runtimeSkills, [
      { workspaceId: 'ws-a', title: 'Repo A', cwd: repoA },
      { workspaceId: 'ws-b', title: 'Repo B', cwd: repoB },
    ]);
    const store = new SkillManagerStore(path.join(tmpRoot, 'state-dir'));
    const manager = new SkillManagerService(ctx, store, { dshHome, agentsHome });
    const dispose = manager.install();

    try {
      // Inspect Repo A catalog
      const catalogA = await manager.getCatalog(repoA);
      const namesA = catalogA.skills.map((s) => s.name);
      expect(namesA).toContain('alpha-global');
      expect(namesA).toContain('beta-agents');
      expect(namesA).toContain('linked-magpie');
      expect(namesA).toContain('repo-a-only');
      expect(namesA).toContain('office-docx');
      expect(catalogA.diagnostics.some((d) => d.path.includes('broken-skill'))).toBe(true);

      const alphaItem = catalogA.skills.find((s) => s.name === 'alpha-global')!;
      const betaItem = catalogA.skills.find((s) => s.name === 'beta-agents')!;
      const linkedItem = catalogA.skills.find((s) => s.name === 'linked-magpie')!;
      expect(linkedItem.isSymlink).toBe(true);

      // Disable beta globally, and disable alpha ONLY in Repo A, while force-enabling beta in Repo A!
      await manager.toggleSkill({ key: betaItem.key, enabled: false, workspacePath: null });
      await manager.toggleSkill({ key: alphaItem.key, enabled: false, workspacePath: repoA });
      await manager.toggleSkill({ key: betaItem.key, enabled: true, workspacePath: repoA });

      // In Repo A context: alpha is hidden, beta is visible!
      const listInA = await ctx.skills.list({ cwd: repoA });
      expect(listInA.map((s) => s.name)).not.toContain('alpha-global');
      expect(listInA.map((s) => s.name)).toContain('beta-agents');
      expect(await ctx.skills.get('alpha-global', { cwd: repoA })).toBeUndefined();
      expect((await ctx.skills.get('beta-agents', { cwd: repoA }))?.name).toBe('beta-agents');

      // In Repo B context: alpha is still visible, beta is globally disabled!
      const listInB = await ctx.skills.list({ cwd: repoB });
      expect(listInB.map((s) => s.name)).toContain('alpha-global');
      expect(listInB.map((s) => s.name)).not.toContain('beta-agents');

      // Snapshot also obeys workspace visibility
      const snapInB = await ctx.skills.snapshot({ cwd: repoB });
      expect(snapInB.skills.map((s) => s.name)).not.toContain('beta-agents');

      // Resetting Repo A restores inherited defaults
      await manager.resetWorkspace(repoA);
      const listAfterReset = await ctx.skills.list({ cwd: repoA });
      expect(listAfterReset.map((s) => s.name)).toContain('alpha-global');
      expect(listAfterReset.map((s) => s.name)).not.toContain('beta-agents');
      expect(ctx.getInvalidateCount()).toBeGreaterThanOrEqual(4);
    } finally {
      dispose();
    }

    // After dispose(), original ctx.skills methods are cleanly restored with no filtering!
    const restored = await ctx.skills.list({ cwd: repoB });
    expect(restored.map((s) => s.name)).toContain('beta-agents');
  });

  test('uninstalling a symlinked/junctioned skill removes ONLY the link and preserves target data', async () => {
    const ctx = createFakeSkillsCtx(() => []);
    const store = new SkillManagerStore(path.join(tmpRoot, 'state-symlink'));
    const manager = new SkillManagerService(ctx, store, { dshHome, agentsHome });
    const dispose = manager.install();

    try {
      const catalog = await manager.getCatalog(null);
      const linked = catalog.skills.find((s) => s.name === 'linked-magpie')!;
      expect(linked).toBeTruthy();
      expect(linked.isSymlink).toBe(true);
      expect(linked.removable).toBe(true);

      const res = await manager.uninstallSkill({ key: linked.key, workspacePath: null });
      expect(res.removedPath).toBeTruthy();
      expect(res.wasSymlink).toBe(true);

      // The link inside ~/.dsh/skills is gone...
      expect(existsSync(path.join(dshHome, 'skills', 'linked-magpie'))).toBe(false);
      // ...but the external target directory and all files inside it remain 100% untouched!
      expect(existsSync(externalTarget)).toBe(true);
      expect(await fs.readFile(path.join(externalTarget, 'KEEP_ME.txt'), 'utf8')).toBe('precious-user-data');
    } finally {
      dispose();
    }
  });

  test('creates a workspace skill, reads its full detail, and uninstalls it cleanly', async () => {
    const ctx = createFakeSkillsCtx(() => []);
    const store = new SkillManagerStore(path.join(tmpRoot, 'state-create'));
    const manager = new SkillManagerService(ctx, store, { dshHome, agentsHome });
    const dispose = manager.install();

    try {
      const created = await manager.createSkill({
        name: 'deploy-preview',
        description: 'Deploy a preview build for the workspace.',
        whenToUse: 'Use when asked to ship a preview branch.',
        target: 'workspace',
        workspacePath: repoB,
        content: '# Deploy Preview\n\nRun deploy script.',
      });

      const found = created.catalog.skills.find((s) => s.name === 'deploy-preview')!;
      expect(found).toBeTruthy();
      expect(found.source).toBe('project-dsh');

      const detail = await manager.getSkillDetail(found.key, repoB);
      expect(detail.content).toContain('# Deploy Preview');
      expect(detail.files).toContain('SKILL.md');

      const removed = await manager.uninstallSkill({ key: found.key, workspacePath: repoB });
      expect(removed.removedPath).toBeTruthy();
      expect(removed.wasSymlink).toBe(false);
      expect(existsSync(path.join(repoB, '.dsh', 'skills', 'deploy-preview'))).toBe(false);
    } finally {
      dispose();
    }
  });
});
