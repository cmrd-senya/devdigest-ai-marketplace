import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { FAKE_SECRET, MULTI, fixtureMetrics, makeFixtures } from './fixtures/make-fixtures.mjs';
import { buildDigest } from './lib/digest.mjs';
import { LIMITS } from './lib/metrics.mjs';

describe('digest', () => {
  let m;
  before(async () => { m = await fixtureMetrics(makeFixtures(), MULTI); });

  test('untrusted header, briefs, reports, parent reactions', () => {
    const { text } = buildDigest(m);
    assert.match(text, /untrusted data/);
    assert.match(text, /## planner#agent1/);
    assert.match(text, /> Plan X brief/);
    assert.match(text, /## Questions for the user/);
    assert.match(text, /> Planner result used as is\./);
    assert.match(text, /> Also check Z/);
    assert.match(text, /> ghost report/);
  });

  test('secrets redacted, sensitive output absent, the call listed', () => {
    const { text } = buildDigest(m);
    assert.ok(!text.includes(FAKE_SECRET()));
    assert.match(text, /orphan report, key \[REDACTED\]/);
    assert.match(text, /\[omitted: sensitive path\]/);
    assert.match(text, /## Sensitive calls \(output omitted\)\n\n- main: Bash/);
    assert.ok(m.caveats.redactions >= 1);
  });

  test('long briefs are truncated with a mark; total cap drops items and says so', () => {
    const big = structuredClone(m);
    const a = big.agents.find((x) => x.label === 'planner#agent1');
    assert.ok(LIMITS.brief === 4000);
    a.invocations[0].brief = `${'b'.repeat(3988)} [truncated]`;
    const { text, dropped } = buildDigest(big, 3000);
    assert.ok(dropped > 0);
    assert.match(text, /digest cap reached: \d+ item\(s\) dropped/);
    assert.ok(text.length < 3200);
  });

  test('brief longer than 4 000 characters is cut at collection', async () => {
    const { clip } = await import('./lib/redact.mjs');
    const c = clip('z'.repeat(9000), LIMITS.brief);
    assert.ok(c.length <= 4000 && c.endsWith('[truncated]'));
  });
});
