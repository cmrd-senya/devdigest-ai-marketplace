import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MULTI, SINGLE, fixtureMetrics, makeFixtures } from './fixtures/make-fixtures.mjs';
import { allowedTarget, checkActionItems, readLockedSkills, renderReport, reportPath } from './lib/report.mjs';

const TEMPLATE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'references', 'report-template.md'), 'utf8');

describe('report path', () => {
  test('date-slug name with numeric suffixes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wr-report-'));
    const p1 = reportPath(dir, '2026-12-01', 'plan-x');
    assert.equal(p1, join(dir, '2026-12-01-plan-x.md'));
    writeFileSync(p1, '');
    const p2 = reportPath(dir, '2026-12-01', 'plan-x');
    assert.equal(p2, join(dir, '2026-12-01-plan-x-2.md'));
    writeFileSync(p2, '');
    assert.equal(reportPath(dir, '2026-12-01', 'plan-x'), join(dir, '2026-12-01-plan-x-3.md'));
  });

  test('bad slugs are rejected', () => {
    for (const slug of ['', 'Has-Caps', 'a/b', '../x', 'x'.repeat(41), 'sp ace']) {
      assert.throws(() => reportPath('/tmp', '2026-12-01', slug), /bad slug/);
    }
  });
});

describe('render', () => {
  let multi;
  let single;
  before(async () => {
    const fx = makeFixtures();
    multi = await fixtureMetrics(fx, MULTI);
    single = await fixtureMetrics(fx, SINGLE, { cut: false });
  });

  test('every numbers slot is filled, model slots stay', () => {
    const r = renderReport(TEMPLATE, multi, { first: true, corrupt: 0 });
    assert.ok(!/\{\{/.test(r));
    for (const slot of ['summary', 'critical-path', 'handoffs', 'insights', 'action-items']) assert.ok(r.includes(`<!-- model:${slot} -->`), slot);
    assert.match(r, new RegExp(`Session: \`${MULTI}\``));
    assert.match(r, /Branch: `feat\/x`/);
    assert.match(r, /first recorded run/);
    assert.match(r, /Total cost is incomplete/);
    assert.match(r, /Unpriced models: `test-model-b`/);
    assert.match(r, /ghost#agent3.*from notification/);
    assert.match(r, /agent#agent5: unmatched/);
  });

  test('single-agent variant', () => {
    const r = renderReport(TEMPLATE, single, { first: true, corrupt: 0 });
    assert.match(r, /Single-agent session/);
    assert.ok(!r.includes('<!-- model:handoffs -->'));
    assert.ok(r.includes('<!-- model:insights -->'));
  });

  test('stale prices warn with the as_of date', () => {
    const stale = { ...single, pricing: { ...single.pricing, stale: true, as_of: '2025-01-01' } };
    assert.match(renderReport(TEMPLATE, stale, null), /Prices may be stale: pricing.json as_of 2025-01-01/);
  });

  test('a leftover slot fails', () => {
    assert.throws(() => renderReport(`${TEMPLATE}\n{{numbers:nope}}`, single, null), /unfilled template slot/);
  });

  test('trend block against the median', () => {
    const tr = { first: false, sessions: 2, corrupt: 1, current: { cost_usd: 2, agents: 3, bounces: 1, user_interventions: 0, user_wait_share: 0.5 },
      median: { cost_usd: 1, agents: 2, bounces: 0, user_interventions: 1, user_wait_share: 0.25 } };
    const r = renderReport(TEMPLATE, single, tr);
    assert.match(r, /median of the previous 2 session/);
    assert.match(r, /\| Cost \| \$2\.00 \| \$1\.00 \| \$1\.00 \|/);
    assert.match(r, /Corrupt runs.jsonl lines skipped by the trend: 1/);
  });
});

const item = (n, title, body) => `### Action item ${n}: ${title}\n\nFinding: something.\n\n${body}\n`;
const diff = (path) => `\`\`\`diff\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-a\n+b\n\`\`\``;

describe('action items', () => {
  const locked = new Set(['vendored-skill']);

  test('agent definitions and unpinned local skills are accepted', () => {
    const text = `## 11. Action items\n\n${item(1, 'Brief', diff('.claude/agents/specreator.md'))}${item(2, 'Skill', diff('.claude/skills/local-skill/references/brief.md'))}${item(3, 'Note', 'Plain text only.')}\n## 12. Trend\n`;
    const { items, errors } = checkActionItems(text, locked);
    assert.deepEqual(errors, []);
    assert.deepEqual(items.map((i) => [i.n, i.targets]), [[1, ['.claude/agents/specreator.md']], [2, ['.claude/skills/local-skill/references/brief.md']], [3, []]]);
  });

  test('pinned skills, other paths and traversal are rejected', () => {
    for (const p of ['.claude/skills/vendored-skill/SKILL.md', 'src/app.ts', '.claude/agents/../x.md', '/etc/passwd', '.claude/agents/sub/x.md']) {
      const { errors } = checkActionItems(item(1, 'x', diff(p)), locked);
      assert.equal(errors.length > 0, true, p);
    }
    assert.match(allowedTarget('.claude/skills/vendored-skill/SKILL.md', locked), /pinned/);
  });

  test('plugin agents get plain-text proposals, never diffs', () => {
    const ok = checkActionItems(item(1, 'Implementer brief', 'Target: plugin sdd-engineering\n\nProposal: ...'), locked);
    assert.deepEqual(ok.errors, []);
    assert.equal(ok.items[0].plugin, 'sdd-engineering');
    const bad = checkActionItems(item(1, 'Implementer brief', `Target: plugin sdd-engineering\n\n${diff('.claude/agents/implementer.md')}`), locked);
    assert.match(bad.errors[0], /never patched/);
  });

  test('missing Finding line and bad numbering are errors', () => {
    const { errors } = checkActionItems('### Action item 2: x\n\nno finding\n', locked);
    assert.equal(errors.length, 2);
  });

  test('skills-lock.json keys', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wr-lock-'));
    assert.deepEqual([...readLockedSkills(dir)], []);
    writeFileSync(join(dir, 'skills-lock.json'), JSON.stringify({ version: 1, skills: { a: {}, b: {} } }));
    assert.deepEqual([...readLockedSkills(dir)], ['a', 'b']);
    writeFileSync(join(dir, 'skills-lock.json'), '{ broken');
    assert.equal(readLockedSkills(dir), null);
    assert.match(allowedTarget('.claude/skills/any/SKILL.md', null), /could not be read/);
  });
});
