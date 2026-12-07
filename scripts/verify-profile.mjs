#!/usr/bin/env node
/**
 * Verify a packed or installed dsh-skill-manager package.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const report = { mode: 'context', profile: null, checks: [], ok: true };
const argv = process.argv.slice(2);
const jsonMode = argv.includes('--json');
const profileName = option('--profile');
const contextMode = argv.includes('--context') || !profileName;
const tarballOption = option('--tarball');

report.mode = contextMode ? 'context' : 'profile';
report.profile = profileName ?? null;

if (profileName !== undefined && !/^[A-Za-z0-9._-]+$/.test(profileName)) {
  fail('profile 名称只能包含字母、数字、点、下划线和短横线。');
}
if (profileName && argv.includes('--context')) {
  fail('Choose either --context or --profile, not both.');
}

if (contextMode) {
  const tarball = tarballOption ? path.resolve(tarballOption) : packPackage();
  if (!fs.existsSync(tarball)) fail(`Tarball does not exist: ${tarball}`);
  record('tarball', tarball);
  record('tarballBytes', fs.statSync(tarball).size);
  const vitest = path.join(root, 'node_modules', 'vitest', 'vitest.mjs');
  if (!fs.existsSync(vitest)) fail('vitest is not installed; run npm install first.');
  const result = spawnSync(
    process.execPath,
    [vitest, 'run', '--config', 'vitest.config.ts', 'tests/install-context.test.ts'],
    {
      cwd: root,
      stdio: jsonMode ? 'pipe' : 'inherit',
      encoding: 'utf8',
      env: { ...process.env, DSH_SKILL_MANAGER_TARBALL: tarball, DSH_SKILL_MANAGER_REPO_ROOT: root },
    },
  );
  if (jsonMode) {
    record('vitestStdout', tail(result.stdout));
    record('vitestStderr', tail(result.stderr));
  }
  if (result.status !== 0) {
    report.ok = false;
    record('contextTest', { ok: false, exitCode: result.status ?? 1 });
    think('上下文安装校验失败：请检查 tests/install-context.test.ts 输出。');
  } else {
    record('contextTest', { ok: true });
    think('上下文安装校验通过：tarball 内的 dist/host/index.js 在最小 DSH 上下文中成功激活。');
  }
} else {
  const home = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh');
  const profileDir = path.join(home, 'profiles', profileName);
  const manifestPath = path.join(profileDir, 'package.json');
  if (!fs.existsSync(manifestPath)) fail(`Profile manifest not found: ${manifestPath}`);
  const manifest = readJson(manifestPath);
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
  const bundles = manifest.dsh?.profile?.bundles ?? [];
  const installedDir = path.join(profileDir, 'node_modules', 'dsh-skill-manager');
  const installedManifestPath = path.join(installedDir, 'package.json');

  record('profileManifest', manifestPath);
  record('profileDependency', dependencies['dsh-skill-manager'] ?? null);
  record('profileBundleSelected', bundles.includes('dsh-skill-manager'));
  if (!dependencies['dsh-skill-manager']) fail(`Profile ${profileName} does not depend on dsh-skill-manager.`);
  if (!bundles.includes('dsh-skill-manager')) fail(`Profile ${profileName} does not select the dsh-skill-manager bundle.`);
  if (!fs.existsSync(installedManifestPath)) fail(`Installed package not found: ${installedManifestPath}`);
  const installed = readJson(installedManifestPath);
  if (installed.name !== 'dsh-skill-manager') fail(`Installed package is ${installed.name}, expected dsh-skill-manager.`);
  for (const relative of ['dist/host/index.js', 'dist/client.js', 'locale/en.json', 'locale/zh.json', 'docs/DETAIL.zh.md']) {
    if (!fs.existsSync(path.join(installedDir, relative))) fail(`Installed package is missing ${relative}.`);
  }
  record('installedVersion', installed.version);
  record('installedDshEngine', installed.engines?.dsh ?? null);
  think(`profile ${profileName} 清单检查通过（manifest-only，未启动运行时）。`);
}

if (jsonMode) console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);

function record(name, value) {
  report.checks.push({ name, value });
}
function think(message) {
  if (jsonMode) record('message', message);
  else console.log(message);
}
function option(name) {
  const index = argv.indexOf(name);
  if (index < 0) return undefined;
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) fail(`${name} requires a value.`);
  return value;
}
function packPackage() {
  const destination = path.join(root, '.tmp-install', 'pack');
  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(destination, { recursive: true });
  const result = spawnSync(`npm pack --json --pack-destination "${destination.replaceAll('\\', '/')}"`, {
    cwd: root,
    shell: true,
    encoding: 'utf8',
  });
  if (result.status !== 0) fail(`npm pack failed:\n${result.stderr || result.stdout || ''}`);
  const start = result.stdout.indexOf('[');
  const end = result.stdout.lastIndexOf(']');
  if (start < 0 || end < start) fail(`npm pack returned no JSON:\n${result.stdout}`);
  const packed = JSON.parse(result.stdout.slice(start, end + 1));
  const filename = packed[0]?.filename;
  if (!filename) fail(`npm pack produced no tarball:\n${result.stdout}`);
  return path.isAbsolute(filename) ? filename : path.join(destination, filename);
}
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function tail(text, limit = 8000) {
  const value = String(text ?? '');
  return value.length <= limit ? value : value.slice(-limit);
}
function fail(message) {
  console.error(message);
  if (jsonMode) console.log(JSON.stringify({ ...report, ok: false, error: message }, null, 2));
  process.exit(1);
}
