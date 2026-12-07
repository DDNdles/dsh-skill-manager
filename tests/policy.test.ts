import { describe, expect, test } from 'vitest';
import path from 'node:path';
import {
  buildSkillKey,
  EMPTY_STATE,
  isDirectChildOfRoot,
  isSkillEnabledInContext,
  normalizePathKey,
  purgeSkillKey,
  resetWorkspaceOverrides,
  resolveSkillStatus,
  resolveWorkspacePolicyKey,
  sanitizeState,
  setGlobalSkillEnabled,
  setWorkspaceSkillOverride,
} from '../src/core/policy.js';

describe('policy path normalization and canonical skill keys', () => {
  test('normalizes slashes, trailing separators, and Windows drive casing', () => {
    expect(normalizePathKey('C:\\Users\\Alice\\Repo\\', 'win32')).toBe('c:/users/alice/repo');
    expect(normalizePathKey('c:/users/alice/repo///', 'win32')).toBe('c:/users/alice/repo');
    expect(normalizePathKey('/home/alice/project/', 'linux')).toBe('/home/alice/project');
    expect(normalizePathKey('/', 'linux')).toBe('/');
    expect(normalizePathKey('C:\\', 'win32')).toBe('c:/');
    expect(normalizePathKey('', 'linux')).toBe('');
  });

  test('builds stable canonical keys for directory, file, and virtual skills', () => {
    expect(
      buildSkillKey(
        {
          name: 'my-skill',
          source: 'user-dsh',
          baseDir: 'C:\\Users\\Alice\\.dsh\\skills\\my-skill\\',
        },
        'win32',
      ),
    ).toBe('fs:c:/users/alice/.dsh/skills/my-skill:my-skill');

    expect(
      buildSkillKey(
        {
          name: 'flat-skill',
          source: 'user-dsh',
          path: '/home/alice/.dsh/skills/flat-skill.md',
        },
        'linux',
      ),
    ).toBe('file:/home/alice/.dsh/skills/flat-skill.md:flat-skill');

    expect(buildSkillKey({ name: 'office-docx', source: 'bundled', provider: 'dsh-skill-office' }, 'linux')).toBe(
      'virtual:dsh-skill-office:bundled:office-docx',
    );
  });

  test('validates direct child containment and blocks path traversal', () => {
    const root = path.resolve('tmp-skill-root');
    expect(isDirectChildOfRoot(root, path.join(root, 'valid-skill'))).toBe(true);
    expect(isDirectChildOfRoot(root, root)).toBe(false);
    expect(isDirectChildOfRoot(root, path.join(root, 'nested', 'too-deep'))).toBe(false);
    expect(isDirectChildOfRoot(root, path.resolve(root, '..', 'outside'))).toBe(false);
  });
});

describe('per-workspace skill override precedence', () => {
  test('resolves exact cwd, exact projectRoot, and longest ancestor prefix', () => {
    let state = structuredClone(EMPTY_STATE);
    state = setWorkspaceSkillOverride(state, '/repos/monorepo', 'fs:/global:a', 'disabled', undefined, 'linux');
    state = setWorkspaceSkillOverride(
      state,
      '/repos/monorepo/packages/web',
      'fs:/global:a',
      'enabled',
      undefined,
      'linux',
    );

    expect(resolveWorkspacePolicyKey(state, '/repos/monorepo/packages/web', undefined, 'linux')).toBe(
      '/repos/monorepo/packages/web',
    );
    expect(resolveWorkspacePolicyKey(state, '/repos/monorepo/packages/web/src/components', undefined, 'linux')).toBe(
      '/repos/monorepo/packages/web',
    );
    expect(resolveWorkspacePolicyKey(state, '/repos/monorepo/packages/api', undefined, 'linux')).toBe(
      '/repos/monorepo',
    );
    expect(resolveWorkspacePolicyKey(state, '/repos/other', '/repos/monorepo', 'linux')).toBe('/repos/monorepo');
    expect(resolveWorkspacePolicyKey(state, '/repos/monorepo-extra', undefined, 'linux')).toBeUndefined();
  });

  test('enforces global default vs per-workspace enable/disable overrides independently', () => {
    const skillA = { name: 'a', source: 'user-dsh', baseDir: '/home/u/.dsh/skills/a' };
    const skillB = { name: 'b', source: 'user-dsh', baseDir: '/home/u/.dsh/skills/b' };
    const keyA = buildSkillKey(skillA, 'linux');
    const keyB = buildSkillKey(skillB, 'linux');
    let state = structuredClone(EMPTY_STATE);

    // Global disable B, keep A enabled globally
    state = setGlobalSkillEnabled(state, keyB, false);
    // In repo-1: disable A, force-enable B
    state = setWorkspaceSkillOverride(state, '/work/repo-1', keyA, 'disabled', 'Repo One', 'linux');
    state = setWorkspaceSkillOverride(state, '/work/repo-1', keyB, 'enabled', 'Repo One', 'linux');

    // Global scope
    expect(resolveSkillStatus(state, keyA, null, undefined, 'linux')).toEqual({
      enabled: true,
      globalEnabled: true,
      workspaceOverride: 'inherit',
    });
    expect(resolveSkillStatus(state, keyB, null, undefined, 'linux')).toEqual({
      enabled: false,
      globalEnabled: false,
      workspaceOverride: 'inherit',
    });

    // Inside repo-1 (including nested subdirectory)
    expect(isSkillEnabledInContext(state, skillA, '/work/repo-1/src', undefined, 'linux')).toBe(false);
    expect(isSkillEnabledInContext(state, skillB, '/work/repo-1/src', undefined, 'linux')).toBe(true);

    // Inside repo-2 (unaffected by repo-1 overrides)
    expect(isSkillEnabledInContext(state, skillA, '/work/repo-2', undefined, 'linux')).toBe(true);
    expect(isSkillEnabledInContext(state, skillB, '/work/repo-2', undefined, 'linux')).toBe(false);

    // Resetting single override back to inherit restores global default
    state = setWorkspaceSkillOverride(state, '/work/repo-1', keyA, 'inherit', undefined, 'linux');
    expect(isSkillEnabledInContext(state, skillA, '/work/repo-1', undefined, 'linux')).toBe(true);
    expect(isSkillEnabledInContext(state, skillB, '/work/repo-1', undefined, 'linux')).toBe(true);

    // Resetting entire workspace clears all overrides for repo-1
    state = resetWorkspaceOverrides(state, '/work/repo-1', 'linux');
    expect(isSkillEnabledInContext(state, skillB, '/work/repo-1', undefined, 'linux')).toBe(false);
  });

  test('purgeSkillKey removes disabled and workspace override entries cleanly', () => {
    const key = 'fs:/home/u/.dsh/skills/tmp:tmp';
    let state = structuredClone(EMPTY_STATE);
    state = setGlobalSkillEnabled(state, key, false);
    state = setWorkspaceSkillOverride(state, '/work/app', key, 'enabled', undefined, 'linux');

    state = purgeSkillKey(state, key);
    expect(state.globalDisabled[key]).toBeUndefined();
    expect(state.workspaces['/work/app']?.overrides[key]).toBeUndefined();
  });

  test('sanitizeState drops corrupt values and normalizes paths', () => {
    const clean = sanitizeState(
      {
        version: 99,
        globalDisabled: { 'fs:/a:a': true, '': true, 'fs:/bad:b': false },
        workspaces: {
          'C:\\Work\\App\\': {
            path: 'C:\\Work\\App\\',
            title: 'App',
            overrides: {
              'fs:/a:a': 'enabled',
              'fs:/b:b': 'bogus',
              'fs:/c:c': 'inherit',
            },
          },
        },
        customWorkspaces: [{ path: 'C:\\Work\\Custom\\', title: 'Custom' }, { path: '' }],
      },
      'win32',
    );

    expect(clean.version).toBe(1);
    expect(clean.globalDisabled).toEqual({ 'fs:/a:a': true });
    expect(clean.workspaces['c:/work/app']?.overrides).toEqual({ 'fs:/a:a': 'enabled' });
    expect(clean.customWorkspaces).toHaveLength(1);
    expect(clean.customWorkspaces[0].path).toBe('C:\\Work\\Custom\\');
  });
});
