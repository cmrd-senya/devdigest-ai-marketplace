// Synthetic transcripts that mirror the confirmed Claude Code shapes. Invented ids, paths and text.
// Secret-shaped strings are built by concatenation at run time, never stored as literals (D26).
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const CWD = '/fx/repo';
export const SLUG = '-fx-repo';
export const MULTI = 'aaaaaaaa-0000-4000-8000-000000000001';
export const SINGLE = 'bbbbbbbb-0000-4000-8000-000000000002';
export const T0 = Date.parse('2026-12-01T10:00:00.000Z');
export const MODEL_A = 'test-model-a';
export const MODEL_B = 'test-model-b';
/** A token-shaped secret, assembled at run time. */
export const FAKE_SECRET = () => ['gh', 'p_', 'x1'.repeat(18)].join('');

export const PRICING = {
  as_of: '2026-11-01', source: 'https://example.invalid/pricing', currency: 'USD',
  models: { [MODEL_A]: { input: 1, output: 10, cache_write_5m: 2, cache_write_1h: 3, cache_read: 0.5 } },
};

export const usage = (k = 1) => ({
  input_tokens: 100 * k, output_tokens: 50 * k, cache_creation_input_tokens: 1000 * k, cache_read_input_tokens: 2000 * k,
  cache_creation: { ephemeral_5m_input_tokens: 1000 * k, ephemeral_1h_input_tokens: 0 },
  output_tokens_details: { thinking_tokens: 10 * k },
});

const at = (s) => new Date(T0 + s * 1000).toISOString();
const base = (s, extra = {}) => ({ timestamp: at(s), sessionId: 'x', cwd: CWD, gitBranch: 'feat/x', uuid: `u-${s}-${Math.random().toString(36).slice(2, 8)}`, ...extra });

export const user = (s, text, extra = {}) => ({ ...base(s, extra), type: 'user', message: { role: 'user', content: text } });
export const assistant = (s, id, blocks, { model = MODEL_A, k = 1, output } = {}) => {
  const u = usage(k);
  if (output != null) u.output_tokens = output;
  return { ...base(s), type: 'assistant', requestId: `req-${id}`, message: { id, model, role: 'assistant', content: blocks, usage: u } };
};
export const toolUse = (id, name, input) => ({ type: 'tool_use', id, name, input });
export const text = (t) => ({ type: 'text', text: t });
export const result = (s, id, content, { isError = false, toolUseResult, permissionDecision } = {}) => ({
  ...base(s), type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] },
  ...(toolUseResult ? { toolUseResult } : {}), ...(permissionDecision ? { permissionDecision } : {}),
});
export const notification = (taskId, toolUseId, { tokens, tools, ms, result: r = 'finished' } = {}) =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>completed</status>\n<summary>done</summary>\n<result>${r}</result>\n` +
  (tokens != null ? `<usage><subagent_tokens>${tokens}</subagent_tokens><tool_uses>${tools}</tool_uses><duration_ms>${ms}</duration_ms></usage>\n` : '') +
  '</task-notification>';

const jsonl = (entries) => `${entries.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).join('\n')}\n`;

export function multiMain() {
  return [
    { type: 'permission-mode', permissionMode: 'default', sessionId: 'x' },
    user(0, 'Please plan feature X'),
    // One response written as three entries with the same message.id (AC-8).
    assistant(10, 'msg_m1', [{ type: 'thinking', thinking: '' }], { output: 5 }),
    assistant(10, 'msg_m1', [text('Reading the readme.')], { output: 20 }),
    assistant(10, 'msg_m1', [toolUse('tu_r1', 'Read', { file_path: '/fx/repo/README.md' })], { output: 50 }),
    result(11, 'tu_r1', 'readme text'),
    assistant(20, 'msg_m2', [toolUse('tu_a1', 'Agent', { subagent_type: 'planner', description: 'Plan X', prompt: 'Plan X brief' })]),
    result(200, 'tu_a1', [text('Plan written.\nagentId: agent1')], { toolUseResult: { agentId: 'agent1', isAsync: false, status: 'completed' } }),
    assistant(210, 'msg_m3', [text('Planner result used as is.')]),
    assistant(220, 'msg_m4', [toolUse('tu_a2', 'Agent', { subagent_type: 'researcher', description: 'Research Y', prompt: 'Research Y brief' })]),
    result(221, 'tu_a2', 'Async agent launched', { toolUseResult: { agentId: 'agent2', isAsync: true, status: 'async_launched' } }),
    assistant(225, 'msg_m5', [toolUse('tu_a3', 'Agent', { subagent_type: 'ghost', description: 'Ghost job', prompt: 'Ghost brief' })]),
    result(226, 'tu_a3', 'Async agent launched', { toolUseResult: { agentId: 'agent3', isAsync: true, status: 'async_launched' } }),
    user(260, notification('agent3', 'tu_a3', { tokens: 1234, tools: 7, ms: 30000, result: 'ghost report' })),
    { ...base(400), type: 'attachment', attachment: { type: 'queued_command', prompt: notification('agent2', 'tu_a2', { tokens: 999, tools: 2, ms: 1000 }) } },
    assistant(410, 'msg_m6', [text('Researcher found Y.'), toolUse('tu_e1', 'Edit', { file_path: '/fx/repo/plan.md', old_string: 'a', new_string: 'b' })], { model: MODEL_B }),
    result(411, 'tu_e1', 'ok'),
    assistant(420, 'msg_m7', [toolUse('tu_b1', 'Bash', { command: 'cat .env' })]),
    result(421, 'tu_b1', `API_${'TOKEN'}=${FAKE_SECRET()}`, { isError: true }),
    assistant(430, 'msg_m8', [toolUse('tu_b2', 'Bash', { command: 'rm -rf build' })]),
    result(431, 'tu_b2', "The user doesn't want to proceed with this tool use. The tool use was rejected.", { isError: true }),
    assistant(440, 'msg_m9', [toolUse('tu_b3', 'Bash', { command: 'ls' })]),
    result(441, 'tu_b3', 'Exit code 1', { isError: true }),
    assistant(445, 'msg_m10', [toolUse('tu_b4', 'Bash', { command: 'ls' })]),
    result(446, 'tu_b4', 'file'),
    assistant(450, 'msg_m11', [toolUse('tu_r2', 'Read', { file_path: '/fx/repo/README.md' })]),
    result(451, 'tu_r2', 'readme text'),
    assistant(455, 'msg_m12', [toolUse('tu_b5', 'Bash', { command: 'git push' })]),
    result(456, 'tu_b5', 'Blocked', { isError: true, permissionDecision: { decision: 'reject', source: 'hook', reasonType: 'hook' } }),
    assistant(460, 'msg_m13', [text('Done for now.')]),
    { ...base(461), type: 'assistant', message: { id: 'syn', model: '<synthetic>', content: [text('x')], usage: usage(100) } },
    user(600, 'Also check Z'),
    user(610, '[Request interrupted by user]'),
    { ...base(620), type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'auto', preTokens: 1, postTokens: 1 } },
    { ...user(621, 'summary of the conversation'), isCompactSummary: true },
    assistant(630, 'msg_m14', [text('Checked Z.')]),
    '{ this line is not json',
    user(700, '<command-message>workflow-retro</command-message>\n<command-name>/workflow-retro</command-name>'),
    assistant(710, 'msg_m15', [text('retro running')], { k: 1000 }),
  ];
}

export const agent1 = () => [
  user(21, 'Plan X brief'),
  assistant(30, 'msg_s1', [toolUse('tu_s1', 'Read', { file_path: '/fx/repo/README.md' })]),
  result(31, 'tu_s1', 'readme text'),
  assistant(40, 'msg_s2', [toolUse('tu_n1', 'Agent', { subagent_type: 'helper', description: 'Help', prompt: 'help brief' })]),
  result(100, 'tu_n1', 'helped', { toolUseResult: { agentId: 'agent4', isAsync: false } }),
  assistant(110, 'msg_s3', [toolUse('tu_w1', 'Write', { file_path: '/fx/repo/plan.md', content: 'plan' })]),
  result(111, 'tu_w1', 'ok'),
  assistant(190, 'msg_s4', [text('Plan done.')]),
  { ...user(300, 'The coordinator sent a message: also cover Y'), isMeta: true, origin: { kind: 'coordinator' } },
  assistant(320, 'msg_s5', [text('Partial.\n\n## Questions for the user\n- Which DB?')]),
];

export const agent2 = () => [
  { ...base(0), type: 'attachment', attachment: { type: 'queued_command', prompt: 'copied from the parent history' } },
  user(222, 'Research Y brief'),
  assistant(230, 'msg_r1', [toolUse('tu_q1', 'Read', { file_path: '/fx/repo/README.md' })]),
  result(231, 'tu_q1', 'readme text'),
  assistant(390, 'msg_r2', [text('Research report.')]),
];

export const agent4 = () => [user(41, 'help brief'), assistant(90, 'msg_h1', [text('helped')])];
export const agent5 = () => [user(500, 'orphan brief'), assistant(510, 'msg_o1', [text(`orphan report, key ${FAKE_SECRET()}`)])];
export const agent6 = () => [user(705, 'after the retro started'), assistant(706, 'msg_x1', [text('late')], { k: 1000 })];

export const singleMain = () => [
  user(0, 'Fix the typo'),
  assistant(5, 'msg_1', [toolUse('tu_1', 'Read', { file_path: '/fx/repo/a.md' })]),
  result(6, 'tu_1', 'text'),
  assistant(9, 'msg_2', [text('Fixed.')]),
];

/** Writes `projects/-fx-repo/...` under a new temp dir. */
export function makeFixtures(root = mkdtempSync(join(tmpdir(), 'workflow-retro-fx-'))) {
  const projects = join(root, 'projects');
  const dir = join(projects, SLUG);
  const sub = join(dir, MULTI, 'subagents');
  mkdirSync(sub, { recursive: true });
  writeFileSync(join(dir, `${SINGLE}.jsonl`), jsonl(singleMain()));
  writeFileSync(join(dir, `${MULTI}.jsonl`), jsonl(multiMain()));
  const agents = { agent1, agent2, agent4, agent5, agent6 };
  for (const [id, fn] of Object.entries(agents)) writeFileSync(join(sub, `agent-${id}.jsonl`), jsonl(fn()));
  writeFileSync(join(sub, 'agent-agent1.meta.json'), JSON.stringify({ agentType: 'planner', toolUseId: 'tu_a1', description: 'Plan X' }));
  writeFileSync(join(sub, 'agent-agent2.meta.json'), JSON.stringify({ agentType: 'researcher', toolUseId: 'tu_a2', description: 'Research Y' }));
  const old = new Date(T0);
  utimesSync(join(dir, `${SINGLE}.jsonl`), old, old);
  const pricing = join(root, 'pricing.test.json');
  writeFileSync(pricing, JSON.stringify(PRICING));
  return { root, projects, dir, pricing, cwd: CWD };
}

/** Metrics of a fixture session, the same way `collect` computes them. */
export async function fixtureMetrics(fx, id, { cut = true } = {}) {
  const { collectMetrics } = await import('../lib/metrics.mjs');
  const { subagentFiles } = await import('../lib/locate.mjs');
  const { findSelfCut } = await import('../lib/parse.mjs');
  const mainFile = join(fx.dir, `${id}.jsonl`);
  return collectMetrics({
    sessionId: id, mainFile, subagents: subagentFiles(fx.dir, id), pricing: PRICING,
    cut: cut ? await findSelfCut(mainFile) : null,
  });
}
