// Report file name, the numbers sections, the template fill and the action-item check.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fmtClock, fmtDur, fmtInt, fmtPct, fmtTime, fmtUsd, table } from './format.mjs';

export const SLUG_RE = /^[a-z0-9-]{1,40}$/;
export const MODEL_SLOT_RE = /<!-- model:[a-z-]+ -->/;
export const NUMBERS_SLOTS = [
  'title', 'header', 'cost', 'timeline', 'critical-path', 'friction', 'context', 'duplication', 'interventions', 'trend', 'caveats',
];

/** AC-37, AC-38: `<date>-<slug>.md`, with `-2`, `-3` ... when the name is taken. */
export function reportPath(outDir, date, slug) {
  if (!SLUG_RE.test(slug)) throw new Error(`bad slug ${JSON.stringify(slug)}: must match ${SLUG_RE}`);
  let name = `${date}-${slug}.md`;
  for (let i = 2; existsSync(join(outDir, name)); i++) name = `${date}-${slug}-${i}.md`;
  return join(outDir, name);
}

export const sessionDate = (metrics) => new Date(metrics.session.first_ts ?? Date.now()).toISOString().slice(0, 10);

const tok = (t) => [fmtInt(t.input), fmtInt(t.output), fmtInt(t.thinking), fmtInt(t.cache_write), fmtInt(t.cache_read)];

export function warnings(metrics) {
  const w = [];
  if (!metrics.pricing) w.push('No pricing table was loaded: every cost is empty.');
  else if (metrics.pricing.stale) w.push(`Prices may be stale: pricing.json as_of ${metrics.pricing.as_of} is more than 90 days before the session.`);
  if (!metrics.cost.complete) w.push('Total cost is incomplete (see Data caveats).');
  if (metrics.counts.subagents === 0) w.push('Single-agent session: no subagents ran.');
  return w;
}

export function renderSections(metrics, tr) {
  const m = metrics;
  const s = {};
  const agents = m.agents;

  s.title = `${sessionDate(m)}, session ${String(m.session.id).slice(0, 8)}`;

  s.header = [
    `- Session: \`${m.session.id}\``,
    `- First / last timestamp: ${fmtTime(m.session.first_ts)} / ${fmtTime(m.session.last_ts)}`,
    `- Branch: ${m.session.branch ? `\`${m.session.branch}\`` : 'unknown'}`,
    `- Models: ${m.models.length ? m.models.map((x) => `\`${x}\``).join(', ') : 'none'}`,
    `- Pricing as of: ${m.pricing?.as_of ?? 'n/a'}`,
    `- Agents: ${m.counts.agents} (subagents: ${m.counts.subagents}, invocations: ${m.counts.invocations})`,
    `- Total cost: ${m.cost.complete ? fmtUsd(m.cost.total_usd) : `incomplete (priced part ${fmtUsd(m.cost.priced_usd)})`}`,
    ...warnings(m).map((x) => `- **Warning:** ${x}`),
  ].join('\n');

  const share = m.cost.share;
  s.cost = [
    '**Per model**', '',
    table(['Model', 'Responses', 'Input', 'Output', 'of which thinking', 'Cache write', 'Cache read', 'Cost'],
      Object.entries(m.cost.per_model).map(([model, pm]) => [model, fmtInt(pm.responses), ...tok(pm.tokens), pm.cost ? fmtUsd(pm.cost.total) : 'unpriced'])),
    '', '**Per agent**', '',
    table(['Agent', 'Responses', 'Input', 'Output', 'of which thinking', 'Cache write', 'Cache read', 'Cost'],
      agents.map((a) => a.from_notification
        ? [a.label, '–', '–', '–', '–', '–', '–', `${fmtInt(a.from_notification.subagent_tokens)} tokens (from notification)`]
        : [a.label, fmtInt(a.responses), ...tok(a.tokens), a.cost ? fmtUsd(a.cost.total) : 'incomplete'])),
    '', '**Total and cache share**', '',
    table(['Input', 'Output', 'of which thinking', 'Cache write', 'Cache read', 'Cost'], [[...tok(m.tokens), m.cost.complete ? fmtUsd(m.cost.total_usd) : `incomplete (≥ ${fmtUsd(m.cost.priced_usd)})`]]),
    '',
    `- Cache share of input tokens: ${fmtPct(share.token_share)} (read ${fmtPct(share.read_token_share)}, write ${fmtPct(share.write_token_share)})`,
    `- Cache cost: ${fmtUsd(share.cache_cost_usd)}, ${fmtPct(share.cost_share)} of the priced cost`,
  ].join('\n');

  s.timeline = m.counts.subagents === 0
    ? '_Single-agent session: no subagent invocations._'
    : table(['#', 'Agent', 'Invocation', 'Parent', 'Start', 'End', 'Duration', 'Parallel'],
      m.timeline.map((r, i) => [i + 1, `${'↳ '.repeat(Math.max(0, r.depth - 1))}${r.agent}`, r.n,
        r.parent_reason ? `${r.parent} (${r.parent_reason})` : r.parent, fmtClock(r.start), fmtClock(r.end),
        `${fmtDur(r.duration_ms)}${r.from_notification ? ' (from notification)' : ''}`, r.parallel ? 'yes' : '']));

  const t = m.timing;
  s['critical-path'] = table(['Measure', 'Value'], [
    ['Wall time', fmtDur(t.wall_ms)],
    ['Agent active (union of intervals)', `${fmtDur(t.agent_active_ms)} (${fmtPct(t.wall_ms ? t.agent_active_ms / t.wall_ms : null)})`],
    ['Waiting for the user', `${fmtDur(t.user_wait_ms)} (${fmtPct(t.wall_ms ? t.user_wait_ms / t.wall_ms : null)})`],
    ['Neither active nor waiting', fmtDur(t.idle_ms)],
    ['Subagent time, sum / union', `${fmtDur(t.subagent_sum_ms)} / ${fmtDur(t.subagent_union_ms)}`],
    ['Invocations that ran in parallel', fmtInt(t.parallel_invocations)],
  ]);

  const toolNames = [...new Set(agents.flatMap((a) => Object.keys(a.tools)))].sort();
  s.friction = [
    table(['Agent', 'Tool calls', 'Errors', 'Denials (hook / user / mode)', 'Retries', 'Repeated reads', 'Wasted calls'],
      agents.map((a) => [a.label, fmtInt(a.tool_calls), a.tool_errors, `${a.denial_total} (${a.denials.hook} / ${a.denials['user-rejection']} / ${a.denials['permission-mode']})`,
        a.retries, a.repeated_reads, a.wasted_calls])),
    '', '**Tool calls per tool**', '',
    table(['Tool', ...agents.map((a) => a.label)], toolNames.map((n) => [n, ...agents.map((a) => a.tools[n] ?? '')])),
    '',
    `Totals: ${fmtInt(m.friction.tool_calls)} calls, ${m.friction.tool_errors} errors, ${m.friction.denials} denials, ${m.friction.retries} retries, ${m.friction.repeated_reads} repeated reads.`,
  ].join('\n');

  s.context = table(['Agent', 'Peak context (tokens)', 'Compactions'],
    agents.map((a) => [a.label, a.from_notification ? '–' : fmtInt(a.peak_context), a.compactions == null ? 'unknown' : a.compactions]));

  const subs = agents.filter((a) => a.kind !== 'main');
  s.duplication = [
    '**Files read by two or more agents**', '',
    table(['File', 'Agents (reads)', 'Total reads'], m.duplicate_reads.slice(0, 40).map((d) => [`\`${d.path}\``, d.agents.map((x) => `${x.agent} (${x.count})`).join(', '), d.reads])),
    m.duplicate_reads.length > 40 ? `\n_${m.duplicate_reads.length - 40} more not shown._` : '',
    '', '**Per subagent**', '',
    subs.length ? table(['Subagent', 'Rediscovery candidates', 'Bounces', 'Rework candidates'],
      subs.map((a) => [a.label, a.rediscovery?.length ? a.rediscovery.map((p) => `\`${p}\``).join(', ') : '', a.bounces ?? 0,
        a.rework?.length ? a.rework.map((p) => `\`${p}\``).join(', ') : ''])) : '_Single-agent session._',
  ].join('\n');

  s.interventions = [
    `User interventions: ${m.interventions.length}. Interrupts: ${m.interrupts}.`, '',
    table(['#', 'Time', 'Came after', 'Queued while busy'], m.interventions.map((iv, i) => [i + 1, fmtTime(iv.ts), iv.step, iv.queued ? 'yes' : ''])),
  ].join('\n');

  s.trend = renderTrend(tr);

  const unknown = subs.filter((a) => a.parent === 'unknown');
  s.caveats = [
    `- Unpriced models: ${m.cost.unpriced_models.length ? m.cost.unpriced_models.map((x) => `\`${x}\``).join(', ') : 'none'}`,
    `- Malformed transcript lines skipped: ${m.caveats.malformed_lines}`,
    `- Agents with figures from a task notification only: ${m.counts.from_notification}`,
    `- Redactions in excerpts: ${m.caveats.redactions}`,
    `- Subagents with an unknown parent: ${unknown.length}${unknown.length ? ` (${unknown.map((a) => `${a.label}: ${a.parent_reason}`).join(', ')})` : ''}`,
    `- Sensitive-path calls (output omitted): ${m.sensitive_calls.length}`,
    m.cost.split_unknown ? '- Some responses do not split 5-minute and 1-hour cache writes; those writes are priced at the 5-minute rate.' : null,
    tr?.corrupt ? `- Corrupt runs.jsonl lines skipped by the trend: ${tr.corrupt}` : null,
    m.session.self_cut ? '- The turn that started this retro and everything after it are excluded.' : null,
    '- Compaction model calls are not in the transcripts and are not counted.',
  ].filter(Boolean).join('\n');

  return s;
}

function renderTrend(tr) {
  if (!tr || tr.first) return 'first recorded run';
  const fmt = { cost_usd: fmtUsd, agents: fmtInt, bounces: fmtInt, user_interventions: fmtInt, user_wait_share: fmtPct };
  const label = { cost_usd: 'Cost', agents: 'Agents', bounces: 'Bounces', user_interventions: 'User interventions', user_wait_share: 'User-wait share' };
  return [
    `Compared with the median of the previous ${tr.sessions} session(s) in runs.jsonl.`, '',
    table(['Measure', 'This run', 'Median', 'Change'], Object.keys(fmt).map((k) => {
      const a = tr.current[k];
      const b = tr.median[k];
      const d = a != null && b != null ? (k === 'user_wait_share' ? `${((a - b) * 100).toFixed(1)} pp` : fmt[k](a - b)) : '–';
      return [label[k], fmt[k](a), fmt[k](b), d];
    })),
  ].join('\n');
}

/** Fills every `{{numbers:*}}` slot. Model slots stay for the model, except in a single-agent session. */
export function renderReport(template, metrics, tr) {
  const sections = renderSections(metrics, tr);
  let out = template.replace(/\{\{numbers:([a-z-]+)\}\}/g, (all, name) => (name in sections ? sections[name] : all));
  if (metrics.counts.subagents === 0) {
    out = out.replace('<!-- model:handoffs -->', '_Single-agent session: no handoffs._');
  }
  const left = out.match(/\{\{[^}]*\}\}/);
  if (left) throw new Error(`unfilled template slot ${left[0]}`);
  return out;
}

// --- Action items (AC-34, AC-36, D18) ---------------------------------------------------------

export function readLockedSkills(projectDir) {
  const f = join(projectDir, 'skills-lock.json');
  if (!existsSync(f)) return new Set();
  try {
    const j = JSON.parse(readFileSync(f, 'utf8'));
    return new Set(Object.keys(j?.skills && typeof j.skills === 'object' ? j.skills : j ?? {}));
  } catch {
    return null; // unreadable lock: every skill target is refused
  }
}

export function allowedTarget(path, locked) {
  if (!path || path.split('/').some((seg) => seg === '..' || seg === '') || path.startsWith('/')) return 'path must be relative, without ".."';
  if (/^\.claude\/agents\/[^/]+\.md$/.test(path)) return null;
  const m = path.match(/^\.claude\/skills\/([^/]+)\/.+/);
  if (m) {
    if (locked === null) return 'skills-lock.json could not be read';
    return locked.has(m[1]) ? `skill "${m[1]}" is pinned in skills-lock.json` : null;
  }
  return 'only .claude/agents/*.md and unpinned .claude/skills/<name>/** may be changed';
}

/** Parses `### Action item <n>: <title>` sections and checks every diff target. */
export function checkActionItems(text, locked = new Set()) {
  const items = [];
  const errors = [];
  const re = /^### Action item (\d+):[ \t]*(.+)$/gm;
  const heads = [...text.matchAll(re)];
  heads.forEach((h, i) => {
    const start = h.index + h[0].length;
    const nextHead = heads[i + 1]?.index ?? text.length;
    const nextSection = text.slice(start).search(/^## /m);
    const end = Math.min(nextHead, nextSection === -1 ? text.length : start + nextSection);
    const body = text.slice(start, end);
    const n = Number(h[1]);
    const item = { n, title: h[2].trim(), targets: [], plugin: null };
    if (n !== i + 1) errors.push(`action item ${n}: expected number ${i + 1}`);
    if (!/^Finding:\s*\S/m.test(body)) errors.push(`action item ${n}: missing "Finding:" line`);
    item.plugin = body.match(/^Target:\s*plugin\s+([A-Za-z0-9_.-]+)/m)?.[1] ?? null;
    const diffs = [...body.matchAll(/```diff\n([\s\S]*?)```/g)].map((d) => d[1]);
    if (item.plugin && diffs.length) errors.push(`action item ${n}: a plugin's agent is never patched; write the proposal as plain text`);
    for (const d of diffs) {
      const plus = [...d.matchAll(/^\+\+\+ (?:b\/)?(\S+)/gm)].map((x) => x[1]);
      const minus = [...d.matchAll(/^--- (?:a\/)?(\S+)/gm)].map((x) => x[1]).filter((p) => p !== '/dev/null');
      if (!plus.length) errors.push(`action item ${n}: diff has no "+++ b/<path>" line`);
      for (const p of new Set([...plus, ...minus])) {
        const why = allowedTarget(p, locked);
        if (why) errors.push(`action item ${n}: target ${p}: ${why}`);
        else item.targets.push(p);
      }
    }
    item.targets = [...new Set(item.targets)];
    items.push(item);
  });
  return { items, errors };
}
