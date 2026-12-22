import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FAKE_SECRET, MULTI, SINGLE, makeFixtures } from './fixtures/make-fixtures.mjs';

const RETRO = join(dirname(fileURLToPath(import.meta.url)), 'retro.mjs');

function run(args, cwd) {
  const r = spawnSync(process.execPath, [RETRO, ...args], { cwd, encoding: 'utf8' });
  return { code: r.status, out: r.stdout ? (() => { try { return JSON.parse(r.stdout); } catch { return r.stdout; } })() : null, err: r.stderr };
}

function setup() {
  const fx = makeFixtures();
  const project = mkdtempSync(join(tmpdir(), 'wr-project-'));
  const work = mkdtempSync(join(tmpdir(), 'wr-work-'));
  const common = ['--projects-dir', fx.projects, '--cwd', fx.cwd, '--pricing', fx.pricing];
  return { fx, project, work, common };
}

const MODEL_TEXT = {
  summary: '- Planner bounced once.',
  'critical-path': 'Researcher and planner could have started together.',
  handoffs: 'The planner brief should carry the README facts.',
  insights: 'planner#agent1: hard: DB choice; easy: plan; duplicated: README; missed: none. Verdict: used as is.',
  'action-items': '### Action item 1: Carry README facts in the planner brief\n\nFinding: rediscovery of README.\n\n```diff\n--- a/.claude/agents/planner.md\n+++ b/.claude/agents/planner.md\n@@ -1 +1 @@\n-a\n+b\n```\n',
};
const fill = (text) => text.replace(/<!-- model:([a-z-]+) -->/g, (_, k) => MODEL_TEXT[k] ?? '');

describe('retro.mjs end to end', () => {
  test('collect, render, fill, record', () => {
    const { project, work, common } = setup();
    const c = run(['collect', ...common, '--work', work], project);
    assert.equal(c.code, 0, c.err);
    assert.equal(c.out.session_id, MULTI);
    assert.equal(c.out.self_excluded, true);
    assert.equal(c.out.subagents, 5);
    assert.equal(c.out.cost_complete, false);
    assert.ok(existsSync(join(work, 'metrics.json')) && existsSync(join(work, 'digest.md')));
    assert.ok(!readFileSync(join(work, 'digest.md'), 'utf8').includes(FAKE_SECRET()));
    assert.deepEqual(readdirSync(project), [], 'collect writes nothing into the project');

    assert.equal(run(['render', '--work', work, '--slug', 'Bad Slug', '--cwd', project], project).code, 64);
    const r = run(['render', '--work', work, '--slug', 'plan-x', '--cwd', project], project);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out.report, join(project, 'docs', 'workflow-retros', '2026-12-01-plan-x.md'));

    const early = run(['record', '--work', work], project);
    assert.equal(early.code, 64);
    assert.match(early.err, /model slot left/);

    writeFileSync(r.out.report, fill(readFileSync(r.out.report, 'utf8')));
    const rec = run(['record', '--work', work], project);
    assert.equal(rec.code, 0, rec.err);
    assert.equal(rec.out.cost, 'incomplete');
    assert.equal(rec.out.agents, 6);
    assert.deepEqual(rec.out.action_items.map((i) => i.title), ['Carry README facts in the planner brief']);
    const lines = readFileSync(join(project, 'docs', 'workflow-retros', 'runs.jsonl'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    assert.equal(JSON.parse(lines[0]).report, 'docs/workflow-retros/2026-12-01-plan-x.md');
    assert.equal(run(['record', '--work', work], project).code, 64, 'a second record is refused');

    // A second render of the same session gets a suffix and a trend line that ignores this session.
    const r2 = run(['render', '--work', work, '--slug', 'plan-x', '--cwd', project], project);
    assert.equal(r2.out.report, join(project, 'docs', 'workflow-retros', '2026-12-01-plan-x-2.md'));
    assert.match(readFileSync(r2.out.report, 'utf8'), /first recorded run/);
  });

  test('action item against a pinned skill is refused', () => {
    const { project, work, common } = setup();
    writeFileSync(join(project, 'skills-lock.json'), JSON.stringify({ skills: { pinned: {} } }));
    run(['collect', ...common, '--work', work], project);
    const r = run(['render', '--work', work, '--slug', 'pinned', '--cwd', project], project);
    const text = fill(readFileSync(r.out.report, 'utf8')).replaceAll('.claude/agents/planner.md', '.claude/skills/pinned/SKILL.md');
    writeFileSync(r.out.report, text);
    const rec = run(['record', '--work', work], project);
    assert.equal(rec.code, 64);
    assert.match(rec.err, /pinned in skills-lock.json/);
    assert.ok(!existsSync(join(project, 'docs', 'workflow-retros', 'runs.jsonl')));
  });

  test('single-agent session by id', () => {
    const { project, work, common } = setup();
    const c = run(['collect', ...common, '--work', work, '--session', SINGLE], project);
    assert.equal(c.code, 0, c.err);
    assert.equal(c.out.subagents, 0);
    assert.equal(c.out.self_excluded, false);
    assert.ok(c.out.warnings.some((w) => /Single-agent/.test(w)));
  });

  test('unknown session id exits 2 with the recent listing and writes nothing', () => {
    const { project, work, common } = setup();
    const c = run(['collect', ...common, '--work', join(work, 'w'), '--session', 'nope'], project);
    assert.equal(c.code, 2);
    assert.match(c.err, /^session nope not found/);
    assert.match(c.err, new RegExp(MULTI));
    assert.ok(!existsSync(join(work, 'w')));
  });

  test('a work dir inside the project is refused', () => {
    const { fx, common } = setup();
    const c = run(['collect', ...common, '--work', join(fx.cwd, 'tmp')], '/');
    assert.equal(c.code, 64);
  });

  test('usage errors', () => {
    assert.equal(run(['bogus'], '/').code, 64);
    assert.equal(run(['collect', '--nope'], '/').code, 64);
  });
});
