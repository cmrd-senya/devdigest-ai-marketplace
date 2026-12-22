// The runs.jsonl line (AC-39, AC-44) and the trend against earlier runs (AC-40, D23).

export const RUN_KEYS = [
  'schema', 'recorded_at', 'session_id', 'session_start', 'branch', 'slug', 'report', 'models', 'agents',
  'subagents', 'invocations', 'agent_types', 'tokens', 'cost_usd', 'cost_complete', 'pricing_as_of', 'wall_ms',
  'agent_active_ms', 'user_wait_ms', 'tool_calls', 'tool_errors', 'denials', 'retries', 'duplicate_file_reads',
  'bounces', 'user_interventions', 'peak_context_max', 'compactions', 'action_items',
];

const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());

/** Numbers and ids only; the only free text is `slug` (validated) and the report path. */
export function runLine(metrics, { slug, report }, actionItems, now = new Date()) {
  const t = metrics.tokens;
  return {
    schema: 1,
    recorded_at: now.toISOString(),
    session_id: metrics.session.id,
    session_start: iso(metrics.session.first_ts),
    branch: metrics.session.branch ?? null,
    slug,
    report,
    models: metrics.models,
    agents: metrics.counts.agents,
    subagents: metrics.counts.subagents,
    invocations: metrics.counts.invocations,
    agent_types: metrics.agent_types,
    tokens: { input: t.input, output: t.output, thinking: t.thinking, cache_write: t.cache_write, cache_read: t.cache_read },
    cost_usd: metrics.cost.complete ? round(metrics.cost.total_usd) : null,
    cost_complete: metrics.cost.complete,
    pricing_as_of: metrics.pricing?.as_of ?? null,
    wall_ms: metrics.timing.wall_ms,
    agent_active_ms: metrics.timing.agent_active_ms,
    user_wait_ms: metrics.timing.user_wait_ms,
    tool_calls: metrics.friction.tool_calls,
    tool_errors: metrics.friction.tool_errors,
    denials: metrics.friction.denials,
    retries: metrics.friction.retries,
    duplicate_file_reads: metrics.duplicate_reads.length,
    bounces: metrics.bounces,
    user_interventions: metrics.interventions.length,
    peak_context_max: metrics.peak_context_max,
    compactions: metrics.compactions,
    action_items: actionItems,
  };
}

const round = (n) => (n == null ? null : Math.round(n * 10000) / 10000);

export function parseRuns(text) {
  const lines = [];
  let corrupt = 0;
  for (const raw of String(text ?? '').split('\n')) {
    if (!raw.trim()) continue;
    try {
      const o = JSON.parse(raw);
      if (o && typeof o === 'object' && typeof o.session_id === 'string') lines.push(o);
      else corrupt++;
    } catch { corrupt++; }
  }
  return { lines, corrupt };
}

export function median(xs) {
  const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export const TREND_FIELDS = {
  cost_usd: (l) => l.cost_usd,
  agents: (l) => l.agents,
  bounces: (l) => l.bounces,
  user_interventions: (l) => l.user_interventions,
  user_wait_share: (l) => (l.wall_ms ? l.user_wait_ms / l.wall_ms : null),
};

/** Median of the latest line of each of the previous 5 sessions (other than this one). */
export function trend(runsText, current) {
  const { lines, corrupt } = parseRuns(runsText);
  const latest = new Map();
  for (const l of lines) {
    if (l.session_id === current.session_id) continue;
    latest.delete(l.session_id);
    latest.set(l.session_id, l);
  }
  const prev = [...latest.values()].slice(-5);
  const now = Object.fromEntries(Object.entries(TREND_FIELDS).map(([k, f]) => [k, f(current)]));
  if (!prev.length) return { first: true, sessions: 0, corrupt, current: now, median: null };
  const med = Object.fromEntries(Object.entries(TREND_FIELDS).map(([k, f]) => [k, median(prev.map(f))]));
  return { first: false, sessions: prev.length, corrupt, current: now, median: med };
}
