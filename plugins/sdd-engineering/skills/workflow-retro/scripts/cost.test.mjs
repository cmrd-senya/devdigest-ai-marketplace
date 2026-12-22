import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PRICING, usage } from './fixtures/make-fixtures.mjs';
import { cacheShare, isStale, priceTokens, usageTokens } from './lib/cost.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

describe('cost', () => {
  test('known rates give the expected USD', () => {
    const c = priceTokens('test-model-a', usageTokens(usage(1)), PRICING);
    close(c.input, 0.0001);
    close(c.output, 0.0005);
    close(c.cache_write, 0.002);
    close(c.cache_read, 0.001);
    close(c.total, 0.0036);
  });

  test('5m and 1h cache writes priced apart; no split means the 5m rate', () => {
    const split = usageTokens({ cache_creation_input_tokens: 1000, cache_creation: { ephemeral_5m_input_tokens: 400, ephemeral_1h_input_tokens: 600 } });
    close(priceTokens('test-model-a', split, PRICING).cache_write, (400 * 2 + 600 * 3) / 1e6);
    const noSplit = usageTokens({ cache_creation_input_tokens: 1000 });
    assert.equal(noSplit.split_known, false);
    close(priceTokens('test-model-a', noSplit, PRICING).cache_write, (1000 * 2) / 1e6);
  });

  test('thinking is reported inside output, not added', () => {
    const t = usageTokens(usage(1));
    assert.equal(t.output, 50);
    assert.equal(t.thinking, 10);
  });

  test('unpriced model gives null, never a guess', () => {
    assert.equal(priceTokens('unknown-model', usageTokens(usage(1)), PRICING), null);
    assert.equal(priceTokens('test-model-a', usageTokens(usage(1)), null), null);
  });

  test('long-prompt tier applies above its threshold', () => {
    const p = { models: { m: { input: 1, output: 1, cache_write_5m: 1, cache_read: 1, long_prompt: { above_tokens: 100, input: 5, output: 5, cache_write_5m: 5, cache_read: 5 } } } };
    close(priceTokens('m', usageTokens({ input_tokens: 100 }), p).total, 100 / 1e6);
    close(priceTokens('m', usageTokens({ input_tokens: 101 }), p).total, 505 / 1e6);
  });

  test('staleness: flagged at 91 days, not at 90', () => {
    const asOf = '2026-01-01';
    const day = 86_400_000;
    assert.equal(isStale(asOf, Date.parse(asOf) + 90 * day), false);
    assert.equal(isStale(asOf, Date.parse(asOf) + 91 * day), true);
  });

  test('cache share', () => {
    const s = cacheShare({ input: 100, cache_write: 300, cache_read: 600 }, { total: 10, cache_write: 2, cache_read: 3 });
    close(s.token_share, 0.9);
    close(s.cost_share, 0.5);
  });

  test('shipped pricing.json has the documented shape', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const p = JSON.parse(readFileSync(join(here, '..', 'pricing.json'), 'utf8'));
    assert.match(p.as_of, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(p.source, /^https:\/\//);
    assert.equal(p.currency, 'USD');
    for (const [id, r] of Object.entries(p.models)) {
      for (const k of ['input', 'output', 'cache_write_5m', 'cache_write_1h', 'cache_read']) {
        assert.ok(Number.isFinite(r[k]) && r[k] > 0, `${id}.${k}`);
      }
    }
  });
});
