// Pricing lookup and per-response cost (AC-24 to AC-27). Rates are USD per million tokens.
import { readFileSync } from 'node:fs';

export const STALE_DAYS = 90;
const DAY = 86_400_000;

export function loadPricing(path) {
  const p = JSON.parse(readFileSync(path, 'utf8'));
  if (!p || typeof p.models !== 'object') throw new Error(`bad pricing table: ${path}`);
  return p;
}

/** Normalized token figures of one response. */
export function usageTokens(u = {}) {
  const n = (v) => (Number.isFinite(v) ? v : 0);
  const cc = u.cache_creation;
  const split = cc && (Number.isFinite(cc.ephemeral_5m_input_tokens) || Number.isFinite(cc.ephemeral_1h_input_tokens));
  const cacheWrite = n(u.cache_creation_input_tokens);
  const w1h = split ? n(cc.ephemeral_1h_input_tokens) : 0;
  return {
    input: n(u.input_tokens),
    output: n(u.output_tokens),
    thinking: n(u.output_tokens_details?.thinking_tokens),
    cache_write: cacheWrite,
    cache_write_5m: split ? Math.max(0, cacheWrite - w1h) : cacheWrite,
    cache_write_1h: w1h,
    cache_read: n(u.cache_read_input_tokens),
    split_known: Boolean(split) || cacheWrite === 0,
  };
}

/** Rates for this response: the long-prompt tier applies when the prompt is above its threshold. */
function ratesFor(entry, t) {
  const lp = entry.long_prompt;
  if (lp && t.input + t.cache_write + t.cache_read > lp.above_tokens) return lp;
  return entry;
}

/** Cost breakdown of one response, or null when the model is not in the table (AC-26). */
export function priceTokens(model, t, pricing) {
  const entry = pricing?.models?.[model];
  if (!entry) return null;
  const r = ratesFor(entry, t);
  const w1h = r.cache_write_1h ?? r.cache_write_5m;
  const part = {
    input: (t.input * r.input) / 1e6,
    output: (t.output * r.output) / 1e6,
    cache_write: (t.cache_write_5m * r.cache_write_5m + t.cache_write_1h * w1h) / 1e6,
    cache_read: (t.cache_read * r.cache_read) / 1e6,
  };
  return { ...part, total: part.input + part.output + part.cache_write + part.cache_read };
}

/** AC-27: `as_of` more than 90 days before the session start. */
export function isStale(asOf, sessionStartMs) {
  const a = Date.parse(asOf);
  if (!Number.isFinite(a) || !Number.isFinite(sessionStartMs)) return true;
  return sessionStartMs - a > STALE_DAYS * DAY;
}

export const emptyTokens = () => ({ input: 0, output: 0, thinking: 0, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, cache_read: 0 });
export const emptyCost = () => ({ input: 0, output: 0, cache_write: 0, cache_read: 0, total: 0 });

export function addInto(target, src) {
  for (const k of Object.keys(target)) if (Number.isFinite(src[k])) target[k] += src[k];
  return target;
}

/** AC-25: cache tokens as a share of all input tokens, cache cost as a share of total cost. */
export function cacheShare(tokens, cost) {
  const allInput = tokens.input + tokens.cache_write + tokens.cache_read;
  return {
    token_share: allInput ? (tokens.cache_write + tokens.cache_read) / allInput : 0,
    read_token_share: allInput ? tokens.cache_read / allInput : 0,
    write_token_share: allInput ? tokens.cache_write / allInput : 0,
    cost_share: cost && cost.total ? (cost.cache_write + cost.cache_read) / cost.total : null,
    cache_cost_usd: cost ? cost.cache_write + cost.cache_read : null,
  };
}
