// Streaming transcript reader and entry classification.
//
// Transcript shapes this file relies on (confirmed on real Claude Code transcripts, 2026-12):
// - Entry `type`: user | assistant | system | attachment, plus bookkeeping types
//   (api-request*, queue-operation, file-history-*, mode, ...) that carry no turn data.
// - Assistant responses: `message.id`, `requestId`, `message.model`, `requestedModel`,
//   `message.usage` with input_tokens, output_tokens, cache_creation_input_tokens,
//   cache_read_input_tokens, cache_creation.{ephemeral_5m_input_tokens, ephemeral_1h_input_tokens},
//   output_tokens_details.thinking_tokens. One response is written as several entries.
// - Tool results: user entry, content block `tool_result` with `tool_use_id`, `is_error`;
//   the entry may carry `toolUseResult` (for Agent: `agentId`, `isAsync`, `status`) and
//   `permissionDecision` ({ decision: accept|reject, source: config|hook, reasonType }).
// - Subagents: `<session>/subagents/agent-<agentId>.jsonl` (+ `agent-<agentId>.meta.json`
//   with `toolUseId`, `agentType`, `description`). Every entry has `agentId`, `isSidechain: true`.
//   New input from the parent (SendMessage) is a user entry with `isMeta` and
//   `origin: { kind: "coordinator" }`.
// - Task notifications: a user entry whose string content starts with `<task-notification>`,
//   or an attachment `{ type: "queued_command", prompt: "<task-notification>..." }`. Tags:
//   task-id (= agentId for agents), tool-use-id, status, summary, result,
//   usage{subagent_tokens, tool_uses, duration_ms}.
// - Compaction: `{ type: "system", subtype: "compact_boundary", compactMetadata }`; the summary
//   that follows is a user entry with `isCompactSummary: true`.
// - Skill invocation: typed command is a user string with `<command-name>/name</command-name>`;
//   model invocation is a `Skill` tool_use with `input.skill` (plugin skills are `plugin:name`).
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export const SPAWN_TOOLS = new Set(['Agent', 'Task']);
export const RESUME_TOOLS = new Set(['SendMessage']);
export const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
export const TURN_TYPES = new Set(['user', 'assistant', 'system', 'attachment']);
export const COMPACTION_MARKERS = [{ type: 'system', subtype: 'compact_boundary' }];
export const NON_USER_PREFIXES = [
  '<task-notification>', '<local-command-stdout>', '<local-command-stderr>',
  '<local-command-caveat>', '<system-reminder>',
];
export const INTERRUPT_PREFIX = '[Request interrupted by user';
export const QUESTIONS_HEADING = /^#{1,6}[ \t]*Questions for the user[ \t]*$/im;
export const SKILL_NAME = 'workflow-retro';

// Denial classification (AC-15). Structured field first, then a fixed text pattern list.
export const DENIAL_PATTERNS = [
  ['user-rejection', /^The user doesn't want to (?:proceed with|take) this/i],
  ['user-rejection', /\buser (?:rejected|denied|declined)\b/i],
  ['hook', /\bhook (?:error|blocked|denied)\b|^(?:PreToolUse|PostToolUse)[^\n]{0,40}(?:hook|blocked|denied)|blocked by (?:a |the )?hook/i],
  ['permission-mode', /permission (?:to use [^\n]{0,80} )?(?:was |has been )?denied|denied by (?:the )?(?:auto mode|permission|classifier)|not allowed in [\w -]{0,20}mode|permission mode|auto mode classifier/i],
];

export function denialKind(permissionDecision, errorText) {
  if (permissionDecision && permissionDecision.decision === 'reject') {
    return permissionDecision.source === 'hook' || permissionDecision.reasonType === 'hook' ? 'hook' : 'permission-mode';
  }
  const t = String(errorText ?? '').trim();
  for (const [kind, re] of DENIAL_PATTERNS) if (re.test(t)) return kind;
  return null;
}

/** Async generator over parsed lines. Bad JSON is counted in `stats.malformed` and skipped (AC-46). */
export async function* readEntries(file, stats = { malformed: 0 }) {
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  let line = 0;
  for await (const raw of rl) {
    line++;
    if (!raw.trim()) continue;
    let e;
    try { e = JSON.parse(raw); } catch { stats.malformed++; continue; }
    if (!e || typeof e !== 'object' || Array.isArray(e)) { stats.malformed++; continue; }
    yield { e, line };
  }
}

export function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (typeof b === 'string' ? b : b?.type === 'text' ? b.text ?? '' : '')).join('\n');
}

export function userText(e) {
  if (e.type === 'attachment') return typeof e.attachment?.prompt === 'string' ? e.attachment.prompt : '';
  return textOf(e.message?.content);
}

const hasToolResult = (content) => Array.isArray(content) && content.some((b) => b?.type === 'tool_result');

/**
 * assistant-response | synthetic | tool-result | real-user | interrupt | task-notification |
 * coordinator-input | compaction | meta | other
 */
export function classify(e) {
  if (COMPACTION_MARKERS.some((m) => Object.entries(m).every(([k, v]) => e[k] === v))) return 'compaction';
  if (e.type === 'assistant') return e.message?.model === '<synthetic>' ? 'synthetic' : 'assistant-response';
  if (e.type === 'attachment') {
    if (e.attachment?.type !== 'queued_command' || typeof e.attachment.prompt !== 'string') return 'other';
    return classifyText(e.attachment.prompt);
  }
  if (e.type !== 'user') return 'other';
  const content = e.message?.content;
  if (hasToolResult(content)) return 'tool-result';
  if (e.isCompactSummary) return 'meta';
  if (e.origin?.kind === 'coordinator') return 'coordinator-input';
  if (e.isMeta) return 'meta';
  return classifyText(textOf(content));
}

function classifyText(text) {
  const t = text.trimStart();
  if (t.startsWith('<task-notification>')) return 'task-notification';
  if (t.startsWith(INTERRUPT_PREFIX)) return 'interrupt';
  if (NON_USER_PREFIXES.some((p) => t.startsWith(p))) return 'meta';
  if (!t) return 'meta';
  return 'real-user';
}

/** Dedup key for one API response (AC-8, D11). */
export function responseKey(e) {
  return e.message?.id || e.requestId || e.uuid || null;
}

const tag = (text, name) => text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim() ?? null;

export function parseNotification(text) {
  const num = (name) => {
    const v = tag(text, name);
    return v != null && /^\d+$/.test(v) ? Number(v) : null;
  };
  const usageBlock = tag(text, 'usage');
  return {
    taskId: tag(text, 'task-id'),
    toolUseId: tag(text, 'tool-use-id'),
    status: tag(text, 'status'),
    result: tag(text, 'result'),
    usage: usageBlock == null ? null : {
      subagent_tokens: num('subagent_tokens'), tool_uses: num('tool_uses'), duration_ms: num('duration_ms'),
    },
  };
}

const SKILL_RE = new RegExp(`(?:^|:)${SKILL_NAME}$`);
const COMMAND_RE = new RegExp(`<command-name>/?(?:[a-z0-9-]+:)?${SKILL_NAME}</command-name>`);

/** True for the entry that invoked this skill (typed command or Skill tool call). */
export function isRetroMarker(e) {
  if (e.type === 'user' && !e.isMeta && COMMAND_RE.test(textOf(e.message?.content))) return true;
  if (e.type === 'assistant' && Array.isArray(e.message?.content)) {
    return e.message.content.some((b) => b?.type === 'tool_use' && b.name === 'Skill' && SKILL_RE.test(String(b.input?.skill ?? '')));
  }
  return false;
}

/**
 * Self-exclusion (AC-5, D12): the last real user message at or before the last retro marker.
 * Returns { line, ts } or null.
 */
export async function findSelfCut(file, stats = { malformed: 0 }) {
  let lastReal = null;
  let cut = null;
  for await (const { e, line } of readEntries(file, stats)) {
    if (!TURN_TYPES.has(e.type)) continue;
    const kind = classify(e);
    if (kind === 'real-user') lastReal = { line, ts: Date.parse(e.timestamp) || null };
    if (isRetroMarker(e)) cut = lastReal ?? { line, ts: Date.parse(e.timestamp) || null };
  }
  return cut;
}
