// Leak check (docs/specs/catalog-site.md, R21): builds the site from the test catalog, whose private
// places all hold LEAKCANARY_* markers, and fails if any marker reaches the output.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKER = /LEAKCANARY\w*/gi;
const SITE = resolve(fileURLToPath(import.meta.url), '../..');
const FIXTURE = join(SITE, 'test/fixtures/catalog');

/** @returns {string[]} "file: marker" for every marker in names and contents of files */
export function findMarkers(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap((entry) => {
    const file = join(entry.parentPath, entry.name);
    const text = entry.name + (entry.isFile() ? '\n' + readFileSync(file, 'latin1') : '');
    return [...new Set(text.match(MARKER) ?? [])].map((marker) => `${file.slice(dir.length + 1)}: ${marker}`);
  });
}

/** Builds the site from the test catalog into a directory. */
export function buildFixture(out) {
  const env = { ...process.env, CATALOG_ROOT: FIXTURE, CATALOG_FILE: join(out, 'catalog.json'), ASTRO_TELEMETRY_DISABLED: '1' };
  const dist = join(out, 'dist');
  for (const args of [['scripts/build-index.mjs'], ['node_modules/astro/bin/astro.mjs', 'build', '--outDir', dist]]) {
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { cwd: SITE, env, encoding: 'utf8' });
    if (status !== 0) throw new Error(`${args.join(' ')} failed\n${stdout}${stderr}`);
  }
  return dist;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = realpathSync(mkdtempSync(join(tmpdir(), 'catalog-leaks-')));
  try {
    const dist = buildFixture(out);
    const markers = new Set(findMarkers(FIXTURE).map((line) => line.split(': ').at(-1)));
    const page = readFileSync(join(dist, 'plugins/security-guard/index.html'), 'utf8');
    // Without these the check could pass on an empty site.
    if (markers.size < 30) throw new Error('the test catalog has lost its markers');
    if (!page.includes('security-reviewer') || !page.includes('advisory-db')) throw new Error('the test plugin is missing from the build');

    const leaks = findMarkers(dist);
    if (leaks.length) throw new Error(`private data reached the public site:\n  ${leaks.join('\n  ')}`);
    console.log(`No leaks: none of ${markers.size} markers is in the build`);
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}
