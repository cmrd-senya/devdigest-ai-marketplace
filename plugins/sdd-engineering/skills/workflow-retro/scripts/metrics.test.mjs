import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { MULTI, SINGLE, T0, fixtureMetrics, makeFixtures } from './fixtures/make-fixtures.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

describe('metrics on the multi-agent fixture', () => {
  let m;
  let by;
  before(async () => {
    m = await fixtureMetrics(makeFixtures(), MULTI);
    by = (label) => m.agents.find((a) => a.label === label);
  });

  test('header data and self-exclusion', () => {
    assert.equal(m.session.id, MULTI);
    assert.equal(m.session.branch, 'feat/x');
    assert.equal(m.session.first_ts, T0);
    assert.equal(m.session.self_cut.ts, T0 + 700_000);
    assert.ok(m.session.last_ts < T0 + 700_000, 'nothing from the retro turn');
    assert.ok(!m.agents.some((a) => a.agent_id === 'agent6'), 'subagent started after the cut is dropped');
  });

  test('agents vs invocations; resumed agent is one agent', () => {
    assert.equal(m.counts.agents, 6);
    assert.equal(m.counts.subagents, 5);
    assert.equal(by('planner#agent1').invocations.length, 2);
    assert.equal(m.counts.subagent_invocations, 6);
    assert.deepEqual(m.agent_types, { planner: 1, researcher: 1, helper: 1, unknown: 1, ghost: 1 });
  });

  test('linking: meta, tool result, nested parent, unmatched', () => {
    const a1 = by('planner#agent1');
    assert.deepEqual([a1.parent, a1.link], ['main', 'meta']);
    const helper = by('helper#agent4');
    assert.deepEqual([helper.parent_label, helper.link, helper.depth], ['planner#agent1', 'tool-result', 2]);
    const orphan = by('agent#agent5');
    assert.deepEqual([orphan.parent, orphan.parent_reason], ['unknown', 'unmatched']);
    assert.equal(m.counts.unknown_parents, 1);
  });

  test('copied parent history before the subagent prompt is ignored', () => {
    assert.equal(by('researcher#agent2').first_ts, T0 + 222_000);
  });

  test('notification-only agent uses the notification figures', () => {
    const g = by('ghost#agent3');
    assert.deepEqual(g.from_notification, { subagent_tokens: 1234, tool_uses: 7, duration_ms: 30000 });
    assert.equal(g.tool_calls, 7);
    assert.equal(g.invocations[0].duration_ms, 30000);
    assert.equal(g.compactions, null);
    assert.equal(m.counts.from_notification, 1);
  });

  test('dedup by message.id, tokens with thinking inside output', () => {
    const main = by('main');
    assert.equal(main.responses, 14, 'm1 counted once, synthetic and retro turn skipped');
    assert.equal(m.tokens.output, 23 * 50);
    assert.equal(m.tokens.thinking, 23 * 10);
    assert.equal(m.tokens.input, 23 * 100);
    assert.equal(m.tokens.cache_read, 23 * 2000);
    assert.equal(by('planner#agent1').peak_context, 3100);
  });

  test('cost: unpriced model and notification-only agent make the total incomplete', () => {
    assert.deepEqual(m.cost.unpriced_models, ['test-model-b']);
    assert.equal(m.cost.complete, false);
    assert.equal(m.cost.total_usd, null);
    close(m.cost.priced_usd, 22 * 0.0036);
    assert.equal(m.cost.per_model['test-model-b'].cost, null);
    assert.equal(by('main').cost, null);
    close(by('planner#agent1').cost.total, 5 * 0.0036);
    assert.equal(m.pricing.stale, false);
  });

  test('timeline and parallel marks', () => {
    const rows = m.timeline.map((r) => `${r.agent}:${r.n}:${r.parallel}`);
    assert.deepEqual(rows, [
      'planner#agent1:1:true', 'helper#agent4:1:true', 'researcher#agent2:1:true', 'ghost#agent3:1:true',
      'planner#agent1:2:true', 'agent#agent5:1:false',
    ]);
  });

  test('wall, active and wait time', () => {
    assert.equal(m.timing.wall_ms, 630_000);
    assert.equal(m.timing.user_wait_ms, 140_000);
    assert.ok(m.timing.agent_active_ms > 0 && m.timing.agent_active_ms <= m.timing.wall_ms);
  });

  test('friction: errors, denials, retries, repeated reads', () => {
    const main = by('main');
    assert.equal(main.tool_calls, 11);
    assert.equal(main.tool_errors, 4);
    assert.deepEqual(main.denials, { hook: 1, 'user-rejection': 1, 'permission-mode': 0 });
    assert.equal(main.retries, 1);
    assert.equal(main.repeated_reads, 1);
    assert.equal(main.wasted_calls, 2);
    assert.equal(m.friction.denials, 2);
  });

  test('sensitive call output never kept', () => {
    const err = by('main').errors.find((e) => e.tool === 'Bash' && !e.denial && e.text.includes('omitted'));
    assert.equal(err.text, '[omitted: sensitive path]');
    assert.deepEqual(m.sensitive_calls, [{ agent: 'main', tool: 'Bash' }]);
  });

  test('duplicate reads, rediscovery, bounces, rework', () => {
    assert.equal(m.duplicate_reads.length, 1);
    assert.equal(m.duplicate_reads[0].path, '/fx/repo/README.md');
    assert.equal(m.duplicate_reads[0].agents.length, 3);
    assert.equal(m.duplicate_reads[0].reads, 4);
    const a1 = by('planner#agent1');
    assert.deepEqual(a1.rediscovery, ['/fx/repo/README.md']);
    assert.deepEqual(by('researcher#agent2').rediscovery, ['/fx/repo/README.md']);
    assert.equal(a1.bounces, 2);
    assert.ok(a1.invocations[1].questions);
    assert.equal(m.bounces, 2);
    assert.deepEqual(a1.rework, ['/fx/repo/plan.md']);
  });

  test('interventions, interrupts, compactions, malformed lines', () => {
    assert.equal(m.interventions.length, 1);
    assert.equal(m.interventions[0].step, 'agent#agent5 (invocation 1)');
    assert.equal(m.interrupts, 1);
    assert.equal(by('main').compactions, 1);
    assert.equal(m.caveats.malformed_lines, 1);
  });
});

describe('metrics on the single-agent fixture', () => {
  test('no subagents', async () => {
    const m = await fixtureMetrics(makeFixtures(), SINGLE, { cut: false });
    assert.equal(m.counts.agents, 1);
    assert.equal(m.counts.subagents, 0);
    assert.equal(m.timeline.length, 0);
    assert.equal(m.cost.complete, true);
    close(m.cost.total_usd, 2 * 0.0036);
  });
});
