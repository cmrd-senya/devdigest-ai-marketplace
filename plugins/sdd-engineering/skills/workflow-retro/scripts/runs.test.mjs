import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { FAKE_SECRET, MULTI, fixtureMetrics, makeFixtures } from './fixtures/make-fixtures.mjs';
import { RUN_KEYS, median, parseRuns, runLine, trend } from './lib/runs.mjs';

describe('runs.jsonl line', () => {
  let line;
  before(async () => {
    const m = await fixtureMetrics(makeFixtures(), MULTI);
    line = runLine(m, { slug: 'plan-x', report: 'docs/workflow-retros/2026-12-01-plan-x.md' }, 3, new Date('2026-12-02T00:00:00Z'));
  });

  test('exactly the documented keys', () => {
    assert.deepEqual(Object.keys(line), RUN_KEYS);
    assert.equal(line.schema, 1);
    assert.equal(line.action_items, 3);
    assert.equal(line.cost_usd, null);
    assert.equal(line.cost_complete, false);
    assert.equal(line.subagents, 5);
    assert.equal(line.compactions, 1);
  });

  test('numbers and ids only: no transcript text', () => {
    const s = JSON.stringify(line);
    for (const t of ['Plan X brief', 'orphan', 'Also check Z', 'readme text', FAKE_SECRET()]) assert.ok(!s.includes(t), t);
  });
});

describe('trend', () => {
  const l = (sid, extra) => JSON.stringify({ session_id: sid, cost_usd: 1, agents: 2, bounces: 0, user_interventions: 1, wall_ms: 100, user_wait_ms: 10, ...extra });

  test('first recorded run', () => {
    assert.equal(trend('', { session_id: 's' }).first, true);
  });

  test('median of the latest line of the previous 5 sessions; corrupt lines skipped; null cost left out', () => {
    const text = [
      l('s0', { cost_usd: 100 }), l('s1', { cost_usd: 50 }), l('s1', { cost_usd: 1 }), '{ corrupt', l('s2', { cost_usd: null }),
      l('s3', { cost_usd: 3 }), l('s4', { cost_usd: 5 }), l('s5', { cost_usd: 7 }), l('me', { cost_usd: 999 }),
    ].join('\n');
    const tr = trend(text, { session_id: 'me', cost_usd: 2, agents: 2, bounces: 0, user_interventions: 1, wall_ms: 100, user_wait_ms: 50 });
    assert.equal(tr.first, false);
    assert.equal(tr.sessions, 5); // s1 (latest line), s2, s3, s4, s5; s0 is older; "me" is this session
    assert.equal(tr.corrupt, 1);
    assert.equal(tr.median.cost_usd, 4); // median of 1, 3, 5, 7
    assert.equal(tr.current.user_wait_share, 0.5);
    assert.equal(tr.median.user_wait_share, 0.1);
  });

  test('helpers', () => {
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([null]), null);
    assert.equal(parseRuns('{"x":1}\n').corrupt, 1);
  });
});
