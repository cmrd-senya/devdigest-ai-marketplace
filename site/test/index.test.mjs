import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { buildIndex } from '../scripts/build-index.mjs';
import { findMarkers } from '../scripts/check-leaks.mjs';

const FIXTURE = new URL('./fixtures/catalog', import.meta.url).pathname;
const { index, warnings } = buildIndex(FIXTURE);
const get = (id) => index.artifacts.find((a) => a.id === id);
const plugin = (name) => index.plugins.find((p) => p.name === name);

/** Builds a copy of the test catalog with some files changed. */
function withFiles(files, run) {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-'));
  try {
    cpSync(FIXTURE, dir, { recursive: true });
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), typeof content === 'string' ? content : JSON.stringify(content));
    }
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const rejects = (files, message) => withFiles(files, (dir) => assert.throws(() => buildIndex(dir), message));
const manifest = (fields) => ({ 'plugins/test-runner/.claude-plugin/plugin.json': { name: 'test-runner', version: '1.0.0', ...fields } });

test('a skill record has exactly the documented fields', () => {
  assert.deepEqual(get('marketplace-tools/skill/new-plugin'), {
    id: 'marketplace-tools/skill/new-plugin',
    type: 'skill',
    name: 'new-plugin',
    description: 'Scaffold a new Claude Code plugin inside the marketplace repository. Use when the user asks to create, add or start a new plugin.',
    plugin: 'marketplace-tools',
    version: '0.1.0',
    category: 'development',
    tags: ['marketplace', 'scaffolding'],
    path: 'plugins/marketplace-tools/skills/new-plugin/SKILL.md'
  });
});

test('every type is indexed, with names from files as a fallback', () => {
  for (const id of ['test-runner', 'test-runner/skill/run-tests', 'test-runner/skill/coverage', 'test-runner/agent/test-writer',
    'test-runner/hook/PostToolUse', 'docs-lookup/mcp/docs-index']) assert.ok(get(id), id);
});

test('hooks of one event are one artifact, inline ones included', () => {
  assert.equal(get('security-guard/hook/PreToolUse').count, 3);
  assert.equal(get('security-guard/hook/SessionStart').count, 1);
  assert.deepEqual(plugin('security-guard').runs.hookPaths,
    ['plugins/security-guard/hooks/hooks.json', 'plugins/security-guard/.claude-plugin/plugin.json']);
});

test('components declared in plugin.json', () => {
  const names = plugin('custom-paths').components.map((c) => `${c.type}/${c.name}${c.count ? '×' + c.count : ''}`);
  assert.deepEqual(names, ['skill/one', 'skill/single', 'skill/status', 'skill/about', 'agent/helper', 'hook/Stop×2', 'mcp/file-server', 'mcp/inline-server']);
});

test('requirements, tags and executables', () => {
  const p = plugin('security-guard');
  assert.equal(p.engines, '>=2.1.300');
  assert.deepEqual(p.dependencies, ['test-runner', 'docs-lookup']);
  assert.deepEqual(p.tags, ['security', 'review', 'secrets']);
  assert.deepEqual([p.runs.lsp, p.runs.scripts, p.runs.bin], [true, true, true]);
  assert.equal(plugin('docs-lookup').runs.lsp, true);
});

test('a missing description is a warning', () => {
  assert.equal(get('docs-lookup/skill/find-docs').description, null);
  assert.deepEqual(warnings, ['plugins/docs-lookup/skills/find-docs/SKILL.md: description is missing']);
});

test('no marker reaches the index, and the scanner does see markers', () => {
  assert.doesNotMatch(JSON.stringify(index), /LEAKCANARY/i);
  assert.ok(findMarkers(FIXTURE).length > 30);
  withFiles({ 'out/page.html': '<p>LEAKCANARY_TEST</p>' }, (dir) => {
    assert.deepEqual(findMarkers(join(dir, 'out')), ['page.html: LEAKCANARY_TEST']);
  });
});

test('invalid sources stop the build, name the file and do not quote it', () => {
  rejects({ 'plugins/test-runner/hooks/hooks.json': '{ secret' }, (e) => e.message === 'plugins/test-runner/hooks/hooks.json: invalid JSON');
  rejects({ 'plugins/test-runner/skills/run-tests/SKILL.md': '---\nname: [secret\n---\n' },
    (e) => /^plugins\/test-runner\/skills\/run-tests\/SKILL\.md: invalid frontmatter/.test(e.message) && !e.message.includes('secret'));
  rejects({ 'plugins/test-runner/agents/test-writer.md': '---\nname: x\n' }, /frontmatter is not closed/);
});

test('unsupported components stop the build', () => {
  rejects(manifest({ outputStyles: './styles/' }), /does not support "outputStyles"/);
  rejects(manifest({ experimental: { monitors: [] } }), /does not support "experimental\.monitors"/);
  rejects({ 'plugins/test-runner/monitors/monitors.json': '[]' }, /monitors: the catalog site does not support/);
  rejects(manifest({ mcpServers: './server.mcpb' }), /does not support MCP bundles/);
  rejects({ 'plugins/test-runner/agents/team/lead.md': 'x' }, /subdirectories are not supported/);
});

test('paths cannot leave the plugin', () => {
  rejects(manifest({ agents: './../security-guard/agents/security-reviewer.md' }), /leaves the plugin directory/);
  withFiles({}, (dir) => {
    const link = join(dir, 'plugins/test-runner/agents/other.md');
    symlinkSync(join(dir, 'plugins/security-guard/agents/security-reviewer.md'), link);
    assert.throws(() => buildIndex(dir), /a symlink leaves the plugin directory/);
  });
});

test('the real catalog is valid', () => {
  const real = buildIndex(new URL('../..', import.meta.url).pathname);
  const names = JSON.parse(readFileSync(new URL('../../.claude-plugin/marketplace.json', import.meta.url), 'utf8')).plugins.map((p) => p.name);
  assert.deepEqual(real.index.plugins.map((p) => p.name), names);
});
