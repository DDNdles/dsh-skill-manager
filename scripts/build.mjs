import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

async function walk(directory, visit) {
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      await walk(target, visit);
    } else {
      await visit(target);
    }
  }
}

function assertion(condition, message) {
  if (!condition) throw new Error(message);
}

assertion(Number(process.versions.node.split('.')[0]) >= 24, `Node 24 or newer is required, found ${process.version}`);

await fs.mkdir('dist/host', { recursive: true });
await fs.rm('dist/host/index.js.map', { force: true });
await build({
  entryPoints: ['src/host/index.ts'],
  outfile: 'dist/host/index.js',
  platform: 'node',
  target: 'node24',
  format: 'esm',
  bundle: true,
  packages: 'external',
  sourcemap: false,
});

const client = await build({
  entryPoints: ['src/client/index.tsx'],
  platform: 'browser',
  target: 'es2022',
  format: 'cjs',
  bundle: true,
  write: false,
  external: ['react', 'react/*', '@deepseek-ai/dsh-client-ui-primitives'],
  jsx: 'automatic',
  sourcemap: false,
});
const clientModule = client.outputFiles[0].text;
assertion(!clientModule.includes('sourceMappingURL'), 'The DSH client bundle contains a sourceMappingURL');
await fs.writeFile(
  'dist/client.js',
  `window.__ModuleLoader__.load({id:"dsh-skill-manager",factory:(require)=>{const module={exports:{}};const exports=module.exports;\n${clientModule}\nreturn module.exports;}});\n`,
);

const hostModule = await fs.readFile('dist/host/index.js', 'utf8');
assertion(!hostModule.includes('sourceMappingURL'), 'The host bundle contains a sourceMappingURL');

const leftovers = [];
const offenders = [];
await walk('dist', async (file) => {
  if (file.endsWith('.map')) leftovers.push(file);
  if (/\.(?:js|mjs|cjs|css|d\.ts)$/.test(file)) {
    const text = await fs.readFile(file, 'utf8');
    if (text.includes('sourceMappingURL')) offenders.push(file);
  }
});
assertion(leftovers.length === 0, `Source maps must not ship: ${leftovers.join(', ')}`);
assertion(offenders.length === 0, `Source map comments must not ship: ${offenders.join(', ')}`);
console.log('Built dsh-skill-manager host and DSH client module without source maps');
