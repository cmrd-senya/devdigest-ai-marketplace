#!/usr/bin/env node
// workflow-retro CLI: collect | render | record. See ../SKILL.md.
//   collect [--session <id>] [--projects-dir <dir>] [--cwd <dir>] [--work <dir>] [--pricing <file>]
//   render  --work <dir> --slug <slug> [--out-dir <dir>] [--runs <file>] [--cwd <dir>]
//   record  --work <dir> [--runs <file>] [--cwd <dir>]
// Exit codes: 0 ok, 2 session not found, 64 usage error, 70 internal error.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CliError, EXIT, isMain, printJson, readJson } from './lib/cli.mjs';
import { loadPricing } from './lib/cost.mjs';
import { buildDigest } from './lib/digest.mjs';
import { findSession, projectDir, subagentFiles } from './lib/locate.mjs';
import { collectMetrics } from './lib/metrics.mjs';
import { findSelfCut } from './lib/parse.mjs';
import { MODEL_SLOT_RE, SLUG_RE, checkActionItems, readLockedSkills, renderReport, reportPath, sessionDate, warnings } from './lib/report.mjs';
import { runLine, trend } from './lib/runs.mjs';

export const SKILL_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
export const DEFAULT_PRICING = join(SKILL_DIR, 'pricing.json');
export const TEMPLATE = join(SKILL_DIR, 'references', 'report-template.md');
export const DEFAULT_OUT_DIR = join('docs', 'workflow-retros');

const OPTIONS = {
  session: { type: 'string' }, 'projects-dir': { type: 'string' }, cwd: { type: 'string' }, work: { type: 'string' },
  pricing: { type: 'string' }, slug: { type: 'string' }, 'out-dir': { type: 'string' }, runs: { type: 'string' },
};

const inside = (child, parent) => {
  const r = relative(parent, child);
  return r === '' || (!r.startsWith('..') && !r.startsWith(sep) && !/^[A-Za-z]:/.test(r));
};

export async function collect(o) {
  const cwd = resolve(o.cwd ?? process.cwd());
  const projectsDir = resolve(o['projects-dir'] ?? join(homedir(), '.claude', 'projects'));
  const dir = projectDir(projectsDir, cwd);
  const s = await findSession(dir, o.session);
  const work = resolve(o.work ?? join(tmpdir(), 'workflow-retro', s.id));
  if (inside(work, cwd)) throw new CliError(`work dir ${work} is inside the project; use a temporary directory`, EXIT.USAGE);
  const out = [];
  let pricing = null;
  try { pricing = loadPricing(o.pricing ?? DEFAULT_PRICING); } catch (e) { out.push(`pricing not loaded: ${e.message}`); }
  const cut = s.latest ? await findSelfCut(s.file) : null;
  const metrics = await collectMetrics({ sessionId: s.id, mainFile: s.file, subagents: subagentFiles(dir, s.id), cut, pricing });
  const digest = buildDigest(metrics);
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, 'metrics.json'), `${JSON.stringify(metrics, null, 2)}\n`);
  writeFileSync(join(work, 'digest.md'), digest.text);
  return {
    work, session_id: s.id, analysed_latest: s.latest, self_excluded: Boolean(cut),
    metrics: join(work, 'metrics.json'), digest: join(work, 'digest.md'),
    agents: metrics.counts.agents, subagents: metrics.counts.subagents, invocations: metrics.counts.invocations,
    cost_usd: metrics.cost.total_usd, cost_complete: metrics.cost.complete,
    warnings: [...out, ...warnings(metrics)],
  };
}

export function render(o) {
  if (!o.work) throw new CliError('render needs --work <dir>');
  if (!o.slug || !SLUG_RE.test(o.slug)) throw new CliError(`render needs --slug matching ${SLUG_RE}`);
  const cwd = resolve(o.cwd ?? process.cwd());
  const metrics = readJson(join(o.work, 'metrics.json'));
  const outDir = resolve(cwd, o['out-dir'] ?? DEFAULT_OUT_DIR);
  const runs = resolve(cwd, o.runs ?? join(outDir, 'runs.jsonl'));
  mkdirSync(outDir, { recursive: true });
  const provisional = runLine(metrics, { slug: o.slug, report: null }, 0);
  const tr = trend(existsSync(runs) ? readFileSync(runs, 'utf8') : '', provisional);
  const report = reportPath(outDir, sessionDate(metrics), o.slug);
  writeFileSync(report, renderReport(readFileSync(TEMPLATE, 'utf8'), metrics, tr));
  const info = { report, slug: o.slug, runs, cwd, recorded: false };
  writeFileSync(join(o.work, 'render.json'), `${JSON.stringify(info, null, 2)}\n`);
  return { report, single_agent: metrics.counts.subagents === 0 };
}

export function record(o) {
  if (!o.work) throw new CliError('record needs --work <dir>');
  const infoFile = join(o.work, 'render.json');
  const info = readJson(infoFile);
  if (info.recorded) throw new CliError(`already recorded: ${info.report}`);
  const cwd = resolve(o.cwd ?? info.cwd ?? process.cwd());
  const runs = resolve(cwd, o.runs ?? info.runs);
  const metrics = readJson(join(o.work, 'metrics.json'));
  const text = readFileSync(info.report, 'utf8');
  const slot = text.match(MODEL_SLOT_RE);
  if (slot) throw new CliError(`model slot left in the report: ${slot[0]}`);
  const { items, errors } = checkActionItems(text, readLockedSkills(cwd));
  if (errors.length) throw new CliError(`action items rejected:\n${errors.join('\n')}`);
  const line = runLine(metrics, { slug: info.slug, report: relative(cwd, info.report) }, items.length);
  mkdirSync(dirname(runs), { recursive: true });
  appendFileSync(runs, `${JSON.stringify(line)}\n`);
  writeFileSync(infoFile, `${JSON.stringify({ ...info, recorded: true }, null, 2)}\n`);
  return {
    report: info.report, runs, cost_usd: line.cost_usd, cost: line.cost_complete ? line.cost_usd : 'incomplete',
    agents: line.agents, subagents: line.subagents, single_agent: line.subagents === 0,
    action_items: items.map((i) => ({ n: i.n, title: i.title, targets: i.targets, plugin: i.plugin })),
  };
}

export async function main(argv = process.argv.slice(2)) {
  const [cmd, ...rest] = argv;
  const { values } = parseArgs({ args: rest, options: OPTIONS, strict: true, allowPositionals: false });
  if (cmd === 'collect') return collect(values);
  if (cmd === 'render') return render(values);
  if (cmd === 'record') return record(values);
  throw new CliError('usage: retro.mjs collect|render|record [options]');
}

if (isMain(import.meta.url)) {
  main().then(printJson, (e) => {
    const code = e instanceof CliError ? e.code : e?.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' || e?.code?.startsWith?.('ERR_PARSE_ARGS') ? EXIT.USAGE : EXIT.INTERNAL;
    process.stderr.write(`${e?.message ?? e}\n`);
    process.exit(code);
  });
}
