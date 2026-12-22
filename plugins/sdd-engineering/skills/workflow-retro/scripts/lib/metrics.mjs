// Every number of the report, computed from the transcripts in one streaming pass per file.
// Memory holds aggregates, sets of paths and capped, redacted excerpts only.
import { createHash } from 'node:crypto';
import { addInto, cacheShare, emptyCost, emptyTokens, isStale, priceTokens, usageTokens } from './cost.mjs';
import {
  QUESTIONS_HEADING, SPAWN_TOOLS, TURN_TYPES, WRITE_TOOLS, classify, denialKind, parseNotification,
  readEntries, responseKey, textOf, userText,
} from './parse.mjs';
import { clip, excerpt, isSensitiveCall } from './redact.mjs';

export const LIMITS = { brief: 4000, report: 4000, message: 1000, error: 300, errorsPerAgent: 20, reaction: 1000 };
const SENSITIVE = '[omitted: sensitive path]';

const sha = (s) => createHash('sha1').update(s).digest('hex');
const tsOf = (e) => {
  const t = Date.parse(e.timestamp);
  return Number.isFinite(t) ? t : null;
};

function newAgent(key, kind) {
  return {
    key, kind, agent_id: kind === 'main' ? null : key, meta: null,
    subagent_type: null, description: null, parent: null, parent_reason: null, link: null, tool_use_id: null, spawn_ts: null,
    first_ts: null, last_ts: null, git_branch: null,
    responses: new Map(), invocations: [], compactions: 0,
    tool_calls: 0, tools: {}, tool_errors: 0, denials: { hook: 0, 'user-rejection': 0, 'permission-mode': 0 },
    retries: 0, repeated_reads: 0, retry_key: null, calls: new Map(),
    read_counts: new Map(), read_first: new Map(), read_keys: new Set(), writes: new Map(),
    errors: [], errors_dropped: 0, last_assistant_ts: null, from_notification: null,
  };
}

async function processFile(file, agent, ctx, { cut, isMain }) {
  let inv = null;
  let lastText = null;
  const closeInv = () => {
    if (inv && lastText != null) {
      inv.questions = QUESTIONS_HEADING.test(lastText);
      inv.report = clip(lastText, LIMITS.report, ctx.counters);
    }
    lastText = null;
  };
  const openInv = (t, text, input) => {
    closeInv();
    inv = { start: t, end: t, input, brief: text == null ? null : clip(text, isMain ? LIMITS.message : LIMITS.brief, ctx.counters), report: null, questions: false };
    agent.invocations.push(inv);
  };

  // A subagent file can start with attachments copied from the parent's history (with the
  // parent's timestamps). Everything before the subagent's own prompt is skipped.
  let started = isMain;
  for await (const { e, line } of readEntries(file, ctx.stats)) {
    if (isMain && cut && line >= cut.line) break;
    if (!TURN_TYPES.has(e.type)) continue;
    if (!started) {
      if (e.type === 'attachment') continue;
      started = true;
    }
    const t = tsOf(e);
    if (!isMain && cut?.ts != null && t != null && t >= cut.ts) continue;
    if (!isMain && e.type === 'attachment' && e.attachment?.type === 'queued_command' && classify(e) === 'real-user') continue;
    if (t != null) {
      if (agent.first_ts == null || t < agent.first_ts) agent.first_ts = t;
      if (agent.last_ts == null || t > agent.last_ts) agent.last_ts = t;
    }
    if (!agent.git_branch && e.gitBranch) agent.git_branch = e.gitBranch;

    const kind = classify(e);
    switch (kind) {
      case 'real-user': {
        const text = userText(e);
        const queued = e.type === 'attachment';
        if (isMain) {
          if (!ctx.first_prompt_seen) {
            ctx.first_prompt_seen = true;
            openInv(t, text, 'prompt');
          } else {
            ctx.interventions.push({ ts: t, queued, text: clip(text, LIMITS.message, ctx.counters) });
            if (!queued && agent.last_assistant_ts != null && t != null && t > agent.last_assistant_ts) {
              ctx.wait_intervals.push([agent.last_assistant_ts, t]);
            }
            agent.last_assistant_ts = null;
            if (!queued) openInv(t, null, 'user');
          }
        } else {
          openInv(t, text, inv ? 'resume' : 'prompt');
        }
        break;
      }
      case 'coordinator-input':
        openInv(t, userText(e), 'resume');
        break;
      case 'interrupt':
        if (isMain) ctx.interrupts.push(t);
        break;
      case 'compaction':
        agent.compactions++;
        break;
      case 'task-notification': {
        const n = parseNotification(userText(e));
        if (!n.taskId || ctx.notifications.has(n.taskId)) break;
        ctx.notifications.set(n.taskId, { ...n, ts: t, parent: agent.key });
        if (n.toolUseId && !ctx.agent_links.has(n.taskId)) ctx.agent_links.set(n.taskId, { tool_use_id: n.toolUseId, via: 'notification' });
        if (isMain && n.toolUseId) ctx.pending_reactions.add(n.toolUseId);
        break;
      }
      case 'assistant-response': {
        if (!inv) openInv(t, null, 'none');
        const key = responseKey(e);
        const u = e.message?.usage;
        if (key && u) {
          const model = e.message.model || e.requestedModel || 'unknown';
          const prev = agent.responses.get(key);
          if (!prev || (u.output_tokens ?? 0) > prev.t.output) agent.responses.set(key, { model, t: usageTokens(u) });
        }
        for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
          if (b?.type === 'tool_use') onToolUse(agent, ctx, b, t);
          else if (b?.type === 'text' && b.text?.trim()) {
            lastText = b.text;
            if (isMain && ctx.pending_reactions.size) {
              for (const id of ctx.pending_reactions) ctx.reactions.set(id, clip(b.text, LIMITS.reaction, ctx.counters));
              ctx.pending_reactions.clear();
            }
          }
        }
        if (t != null) agent.last_assistant_ts = t;
        break;
      }
      case 'tool-result':
        for (const b of e.message.content) if (b?.type === 'tool_result') onToolResult(agent, ctx, e, b, isMain);
        break;
      default:
        break;
    }
    if (inv && t != null && t > inv.end) inv.end = t;
  }
  closeInv();
}

function onToolUse(agent, ctx, b, t) {
  const name = String(b.name ?? 'unknown');
  const input = b.input && typeof b.input === 'object' ? b.input : {};
  agent.tool_calls++;
  agent.tools[name] = (agent.tools[name] ?? 0) + 1;
  const key = `${name}:${sha(JSON.stringify(input))}`;
  if (agent.retry_key && agent.retry_key === key) agent.retries++;
  agent.retry_key = null;
  const sensitive = isSensitiveCall(input);
  if (sensitive) ctx.sensitive_calls.push({ agent: agent.key, tool: name, ts: t });
  if (b.id) agent.calls.set(b.id, { name, key, sensitive });
  if (SPAWN_TOOLS.has(name) && b.id) {
    ctx.spawns.set(b.id, {
      parent: agent.key, tool: name, ts: t,
      subagent_type: typeof input.subagent_type === 'string' ? input.subagent_type : null,
      description: typeof input.description === 'string' ? input.description : null,
    });
  }
  const path = typeof input.file_path === 'string' ? input.file_path : typeof input.notebook_path === 'string' ? input.notebook_path : null;
  if (name === 'Read' && path) {
    agent.read_counts.set(path, (agent.read_counts.get(path) ?? 0) + 1);
    if (!agent.read_first.has(path)) agent.read_first.set(path, t);
    const rk = `${path}\u0000${input.offset ?? ''}\u0000${input.limit ?? ''}`;
    if (agent.read_keys.has(rk)) agent.repeated_reads++;
    else agent.read_keys.add(rk);
  }
  if (WRITE_TOOLS.has(name) && path) {
    agent.writes.set(path, Math.max(agent.writes.get(path) ?? 0, t ?? 0));
    for (const rk of agent.read_keys) if (rk.startsWith(`${path}\u0000`)) agent.read_keys.delete(rk);
  }
}

function onToolResult(agent, ctx, e, b, isMain) {
  const call = agent.calls.get(b.tool_use_id);
  if (call && SPAWN_TOOLS.has(call.name)) {
    const text = textOf(b.content);
    const id = (typeof e.toolUseResult?.agentId === 'string' && e.toolUseResult.agentId) || text.match(/agentId:\s*([A-Za-z0-9_-]+)/)?.[1];
    if (id) ctx.agent_links.set(id, { tool_use_id: b.tool_use_id, via: 'tool-result' });
    if (isMain && !e.toolUseResult?.isAsync) ctx.pending_reactions.add(b.tool_use_id);
  }
  if (!b.is_error) return;
  agent.tool_errors++;
  const text = textOf(b.content);
  const denial = denialKind(e.permissionDecision, text);
  if (denial) agent.denials[denial]++;
  if (call) agent.retry_key = call.key;
  if (agent.errors.length < LIMITS.errorsPerAgent) {
    agent.errors.push({ tool: call?.name ?? 'unknown', denial, text: call?.sensitive ? SENSITIVE : clip(text, LIMITS.error, ctx.counters) });
  } else agent.errors_dropped++;
}

// ---------------------------------------------------------------------------------------------

function union(intervals) {
  const xs = intervals.filter(([a, b]) => a != null && b != null && b >= a).sort((x, y) => x[0] - y[0]);
  let total = 0;
  let cur = null;
  for (const [a, b] of xs) {
    if (!cur || a > cur[1]) {
      if (cur) total += cur[1] - cur[0];
      cur = [a, b];
    } else cur[1] = Math.max(cur[1], b);
  }
  if (cur) total += cur[1] - cur[0];
  return total;
}

const shortId = (id) => String(id).replace(/^a(?=[0-9a-f]{8})/, '').slice(0, 7);

function summarizeAgent(a, pricing, unpriced) {
  const tokens = emptyTokens();
  const cost = emptyCost();
  const models = {};
  let peak = 0;
  let priced = true;
  let splitUnknown = false;
  for (const { model, t } of a.responses.values()) {
    addInto(tokens, t);
    const m = (models[model] ??= { responses: 0, tokens: emptyTokens(), cost: emptyCost(), priced: true });
    m.responses++;
    addInto(m.tokens, t);
    peak = Math.max(peak, t.input + t.cache_write + t.cache_read);
    if (!t.split_known) splitUnknown = true;
    const c = priceTokens(model, t, pricing);
    if (c) {
      addInto(m.cost, c);
      addInto(cost, c);
    } else {
      m.priced = false;
      priced = false;
      unpriced.add(model);
    }
  }
  for (const m of Object.values(models)) if (!m.priced) m.cost = null;
  const files_read = [...a.read_counts].map(([path, count]) => ({ path, count })).sort((x, y) => y.count - x.count || x.path.localeCompare(y.path));
  const denialTotal = Object.values(a.denials).reduce((s, n) => s + n, 0);
  return {
    key: a.key,
    label: a.kind === 'main' ? 'main' : `${a.subagent_type ?? 'agent'}#${shortId(a.agent_id)}`,
    kind: a.kind, agent_id: a.agent_id, subagent_type: a.subagent_type,
    description: a.description == null ? null : excerpt(a.description, 200),
    parent: a.parent, parent_reason: a.parent_reason, link: a.link, tool_use_id: a.tool_use_id, spawn_ts: a.spawn_ts,
    first_ts: a.first_ts, last_ts: a.last_ts,
    invocations: a.invocations.map((v) => ({ ...v, duration_ms: v.end != null && v.start != null ? v.end - v.start : null })),
    responses: a.responses.size, models, tokens, cost: priced ? cost : null, priced_cost_usd: cost.total, split_unknown: splitUnknown,
    peak_context: peak, compactions: a.from_notification ? null : a.compactions,
    tool_calls: a.tool_calls, tools: a.tools, tool_errors: a.tool_errors, denials: a.denials, denial_total: denialTotal,
    retries: a.retries, repeated_reads: a.repeated_reads, wasted_calls: a.retries + a.repeated_reads,
    files_read, files_written: [...a.writes.keys()].sort(), errors: a.errors, errors_dropped: a.errors_dropped,
    from_notification: a.from_notification,
  };
}

/**
 * @param {{ sessionId: string, mainFile: string, subagents: {agentId:string,file:string,meta:object|null}[],
 *           cut?: {line:number, ts:number|null}|null, pricing?: object|null }} opts
 */
export async function collectMetrics({ sessionId, mainFile, subagents = [], cut = null, pricing = null }) {
  const ctx = {
    stats: { malformed: 0 }, counters: { redactions: 0 },
    spawns: new Map(), agent_links: new Map(), notifications: new Map(),
    reactions: new Map(), pending_reactions: new Set(),
    interventions: [], interrupts: [], wait_intervals: [], sensitive_calls: [], first_prompt_seen: false,
  };
  const main = newAgent('main', 'main');
  await processFile(mainFile, main, ctx, { cut, isMain: true });

  const subs = [];
  for (const s of subagents) {
    const a = newAgent(s.agentId, 'subagent');
    a.meta = s.meta;
    await processFile(s.file, a, ctx, { cut, isMain: false });
    if (a.first_ts == null) continue; // wholly after the self-exclusion cut, or empty
    subs.push(a);
  }

  // Linking (AC-11, AC-12, D15, D16): meta.json toolUseId, then the spawn's tool_result, then the notification.
  const known = new Map([['main', main], ...subs.map((a) => [a.key, a])]);
  for (const a of subs) {
    let tu = a.meta?.toolUseId && ctx.spawns.has(a.meta.toolUseId) ? a.meta.toolUseId : null;
    let via = tu ? 'meta' : null;
    if (!tu) {
      const l = ctx.agent_links.get(a.agent_id);
      if (l && ctx.spawns.has(l.tool_use_id)) ({ tool_use_id: tu, via } = l);
    }
    const sp = tu ? ctx.spawns.get(tu) : null;
    if (sp) {
      Object.assign(a, { parent: sp.parent, link: via, tool_use_id: tu, spawn_ts: sp.ts,
        subagent_type: sp.subagent_type ?? a.meta?.agentType ?? null, description: sp.description ?? a.meta?.description ?? null });
    } else {
      Object.assign(a, { parent: 'unknown', parent_reason: 'unmatched',
        subagent_type: a.meta?.agentType ?? null, description: a.meta?.description ?? null });
    }
  }

  // Agents known only from a task notification (AC-47).
  const linkedCalls = new Set(subs.map((a) => a.tool_use_id).filter(Boolean));
  const notifOnly = [];
  for (const n of ctx.notifications.values()) {
    if (!n.toolUseId || linkedCalls.has(n.toolUseId) || known.has(n.taskId)) continue;
    const sp = ctx.spawns.get(n.toolUseId);
    if (!sp) continue; // a background shell task, not an agent
    const a = newAgent(n.taskId, 'notification');
    const start = sp.ts;
    const end = n.usage?.duration_ms != null && start != null ? start + n.usage.duration_ms : n.ts;
    Object.assign(a, { parent: sp.parent, link: 'notification', tool_use_id: n.toolUseId, spawn_ts: sp.ts,
      subagent_type: sp.subagent_type, description: sp.description, first_ts: start, last_ts: end,
      from_notification: { subagent_tokens: n.usage?.subagent_tokens ?? null, tool_uses: n.usage?.tool_uses ?? null, duration_ms: n.usage?.duration_ms ?? null } });
    a.invocations.push({ start, end, input: 'prompt', brief: null, report: n.result == null ? null : clip(n.result, LIMITS.report, ctx.counters), questions: QUESTIONS_HEADING.test(n.result ?? '') });
    notifOnly.push(a);
  }
  const allSubs = [...subs, ...notifOnly];
  for (const a of allSubs) known.set(a.key, a);

  const unpriced = new Set();
  const out = [main, ...allSubs].map((a) => summarizeAgent(a, pricing, unpriced));
  const byKey = new Map(out.map((s) => [s.key, s]));
  const labelOf = (key) => (key === 'unknown' ? 'unknown' : byKey.get(key)?.label ?? 'unknown');
  for (const s of out) {
    let depth = 0;
    for (let p = s.parent, guard = 0; p && p !== 'unknown' && guard < 20; p = byKey.get(p)?.parent, guard++) depth++;
    s.depth = depth;
    s.parent_label = s.parent ? labelOf(s.parent) : null;
    if (s.from_notification) s.tool_calls = s.from_notification.tool_uses ?? 0;
    const raw = known.get(s.key);
    s.reaction = raw?.tool_use_id ? ctx.reactions.get(raw.tool_use_id) ?? null : null;
  }

  // Timeline (AC-13).
  const rows = [];
  for (const s of out) {
    if (s.kind === 'main') continue;
    s.invocations.forEach((v, i) => rows.push({ agent: s.label, key: s.key, n: i + 1, parent: s.parent_label, parent_reason: s.parent_reason,
      depth: s.depth, start: v.start, end: v.end, duration_ms: v.duration_ms, parallel: false, from_notification: Boolean(s.from_notification) }));
  }
  rows.sort((x, y) => (x.start ?? 0) - (y.start ?? 0));
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      if (rows[j].start >= rows[i].end) break;
      if (rows[i].start < rows[j].end) rows[i].parallel = rows[j].parallel = true;
    }
  }

  // Critical path and idle time (AC-14).
  const mainSummary = byKey.get('main');
  const first = main.first_ts;
  const last = Math.max(...out.map((s) => s.last_ts ?? -Infinity), main.last_ts ?? -Infinity);
  const mainIntervals = mainSummary.invocations.map((v) => [v.start, v.end]);
  const subIntervals = rows.map((r) => [r.start, r.end]);
  const wall = first != null && Number.isFinite(last) ? last - first : 0;
  const active = union([...mainIntervals, ...subIntervals]);
  const wait = ctx.wait_intervals.reduce((s, [a, b]) => s + (b - a), 0);
  const covered = union([...mainIntervals, ...subIntervals, ...ctx.wait_intervals]);
  const timing = {
    wall_ms: wall, agent_active_ms: active, user_wait_ms: wait, idle_ms: Math.max(0, wall - covered),
    subagent_sum_ms: rows.reduce((s, r) => s + (r.duration_ms ?? 0), 0), subagent_union_ms: union(subIntervals),
    parallel_invocations: rows.filter((r) => r.parallel).length,
  };

  // Duplicate reads (AC-17), rediscovery (AC-18), bounces (AC-22), rework (AC-23).
  const readers = new Map();
  for (const s of out) for (const { path, count } of s.files_read) {
    if (!readers.has(path)) readers.set(path, []);
    readers.get(path).push({ agent: s.label, count });
  }
  const duplicate_reads = [...readers].filter(([, r]) => r.length >= 2)
    .map(([path, r]) => ({ path, agents: r, reads: r.reduce((n, x) => n + x.count, 0) }))
    .sort((x, y) => y.agents.length - x.agents.length || y.reads - x.reads || x.path.localeCompare(y.path));

  let bounces = 0;
  for (const s of out) {
    if (s.kind === 'main') continue;
    const raw = known.get(s.key);
    const parent = raw.parent && raw.parent !== 'unknown' ? known.get(raw.parent) : null;
    const since = raw.spawn_ts ?? raw.first_ts;
    s.rediscovery = parent ? [...raw.read_counts.keys()].filter((p) => parent.read_first.has(p) && parent.read_first.get(p) <= since).sort() : [];
    s.invocations.forEach((v, i) => { v.bounce = Boolean(v.questions) || i < s.invocations.length - 1; });
    s.bounces = s.invocations.filter((v) => v.bounce).length;
    bounces += s.bounces;
    s.rework = parent ? [...raw.writes.keys()].filter((p) => (parent.writes.get(p) ?? -1) > (raw.last_ts ?? Infinity)).sort() : [];
  }

  // User interventions (AC-21).
  const interventions = ctx.interventions.map((iv) => {
    const before = rows.filter((r) => r.end != null && iv.ts != null && r.end <= iv.ts);
    const step = before.length ? before.reduce((a, b) => (b.end > a.end ? b : a)) : null;
    return { ...iv, step: step ? `${step.agent} (invocation ${step.n})` : 'before any subagent' };
  });

  // Totals and cost (AC-9, AC-24 to AC-27).
  const tokens = emptyTokens();
  const cost = emptyCost();
  const perModel = {};
  for (const s of out) {
    addInto(tokens, s.tokens);
    for (const [model, m] of Object.entries(s.models)) {
      const pm = (perModel[model] ??= { responses: 0, tokens: emptyTokens(), cost: m.cost ? emptyCost() : null });
      pm.responses += m.responses;
      addInto(pm.tokens, m.tokens);
      if (m.cost && pm.cost) addInto(pm.cost, m.cost);
      if (m.cost) addInto(cost, m.cost);
    }
  }
  const notifTokens = notifOnly.reduce((n, a) => n + (a.from_notification?.subagent_tokens ?? 0), 0);
  const costComplete = unpriced.size === 0 && notifOnly.length === 0 && Boolean(pricing);

  const subOut = out.filter((s) => s.kind !== 'main');
  return {
    schema: 1,
    session: {
      id: sessionId, first_ts: first, last_ts: Number.isFinite(last) ? last : null, branch: main.git_branch,
      self_cut: cut ? { line: cut.line, ts: cut.ts } : null,
    },
    pricing: pricing ? { as_of: pricing.as_of ?? null, source: pricing.source ?? null, stale: isStale(pricing.as_of, first) } : null,
    counts: {
      agents: out.length, subagents: subOut.length, invocations: out.reduce((n, s) => n + s.invocations.length, 0),
      subagent_invocations: rows.length, from_notification: notifOnly.length,
      unknown_parents: subOut.filter((s) => s.parent === 'unknown').length,
    },
    agent_types: subOut.reduce((m, s) => { const k = s.subagent_type ?? 'unknown'; m[k] = (m[k] ?? 0) + 1; return m; }, {}),
    models: Object.keys(perModel).sort(),
    tokens, notification_tokens: notifTokens,
    cost: {
      total_usd: costComplete ? cost.total : null, priced_usd: cost.total, complete: costComplete, breakdown: cost,
      per_model: perModel, unpriced_models: [...unpriced].sort(),
      split_unknown: out.some((s) => s.split_unknown), share: cacheShare(tokens, cost),
    },
    timing, timeline: rows,
    friction: {
      tool_calls: out.reduce((n, s) => n + s.tool_calls, 0), tool_errors: out.reduce((n, s) => n + s.tool_errors, 0),
      denials: out.reduce((n, s) => n + s.denial_total, 0), retries: out.reduce((n, s) => n + s.retries, 0),
      repeated_reads: out.reduce((n, s) => n + s.repeated_reads, 0),
    },
    duplicate_reads, bounces,
    interventions, interrupts: ctx.interrupts.length,
    compactions: out.reduce((n, s) => n + (s.compactions ?? 0), 0),
    peak_context_max: Math.max(0, ...out.map((s) => s.peak_context)),
    sensitive_calls: ctx.sensitive_calls.map((c) => ({ agent: labelOf(c.agent), tool: c.tool })),
    caveats: { malformed_lines: ctx.stats.malformed, redactions: ctx.counters.redactions },
    agents: out,
  };
}
