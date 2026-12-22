import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { assistant, multiMain, notification, result, text, toolUse, user } from './fixtures/make-fixtures.mjs';
import { classify, denialKind, findSelfCut, isRetroMarker, parseNotification, readEntries, responseKey } from './lib/parse.mjs';

const tmpFile = (lines) => {
  const f = join(mkdtempSync(join(tmpdir(), 'wr-parse-')), 's.jsonl');
  writeFileSync(f, `${lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')}\n`);
  return f;
};

describe('readEntries', () => {
  test('skips and counts malformed lines', async () => {
    const stats = { malformed: 0 };
    const f = tmpFile([user(0, 'a'), '{ broken', '[1,2]', user(1, 'b')]);
    const got = [];
    for await (const { e } of readEntries(f, stats)) got.push(e);
    assert.equal(got.length, 2);
    assert.equal(stats.malformed, 2);
  });
});

describe('classify', () => {
  test('entry kinds', () => {
    assert.equal(classify(user(0, 'hello')), 'real-user');
    assert.equal(classify(user(0, '<command-name>/x</command-name>')), 'real-user');
    assert.equal(classify(user(0, '[Request interrupted by user]')), 'interrupt');
    assert.equal(classify(user(0, notification('a', 'b'))), 'task-notification');
    assert.equal(classify(user(0, '<local-command-stdout>x</local-command-stdout>')), 'meta');
    assert.equal(classify({ ...user(0, 'x'), isMeta: true }), 'meta');
    assert.equal(classify({ ...user(0, 'x'), isCompactSummary: true }), 'meta');
    assert.equal(classify({ ...user(0, 'x'), isMeta: true, origin: { kind: 'coordinator' } }), 'coordinator-input');
    assert.equal(classify(result(0, 't', 'ok')), 'tool-result');
    assert.equal(classify(assistant(0, 'm', [text('x')])), 'assistant-response');
    assert.equal(classify({ ...assistant(0, 'm', []), message: { model: '<synthetic>', content: [] } }), 'synthetic');
    assert.equal(classify({ type: 'system', subtype: 'compact_boundary' }), 'compaction');
    assert.equal(classify({ type: 'attachment', attachment: { type: 'queued_command', prompt: notification('a', 'b') } }), 'task-notification');
    assert.equal(classify({ type: 'attachment', attachment: { type: 'queued_command', prompt: 'typed while busy' } }), 'real-user');
    assert.equal(classify({ type: 'attachment', attachment: { type: 'date' } }), 'other');
  });

  test('response key falls back from message.id to requestId to uuid', () => {
    assert.equal(responseKey({ message: { id: 'm' }, requestId: 'r', uuid: 'u' }), 'm');
    assert.equal(responseKey({ message: {}, requestId: 'r', uuid: 'u' }), 'r');
    assert.equal(responseKey({ uuid: 'u' }), 'u');
  });
});

describe('denials', () => {
  test('structured decision first, then patterns', () => {
    assert.equal(denialKind({ decision: 'reject', source: 'hook' }, ''), 'hook');
    assert.equal(denialKind({ decision: 'reject', source: 'config', reasonType: 'classifier' }, ''), 'permission-mode');
    assert.equal(denialKind(null, "The user doesn't want to proceed with this tool use."), 'user-rejection');
    assert.equal(denialKind(null, 'PreToolUse:Bash hook error: blocked'), 'hook');
    assert.equal(denialKind(null, 'Permission to use Bash with command x has been denied.'), 'permission-mode');
    assert.equal(denialKind(null, 'Exit code 1'), null);
    assert.equal(denialKind({ decision: 'accept' }, 'Exit code 1'), null);
  });
});

describe('notifications', () => {
  test('parses ids and usage', () => {
    const n = parseNotification(notification('a1', 'tu1', { tokens: 12, tools: 3, ms: 4000 }));
    assert.deepEqual([n.taskId, n.toolUseId, n.status], ['a1', 'tu1', 'completed']);
    assert.deepEqual(n.usage, { subagent_tokens: 12, tool_uses: 3, duration_ms: 4000 });
    assert.equal(parseNotification(notification('a1', 'tu1')).usage, null);
  });
});

describe('self-exclusion', () => {
  test('markers: typed command and Skill tool call, plugin-namespaced too', () => {
    assert.ok(isRetroMarker(user(0, '<command-name>/workflow-retro</command-name>')));
    assert.ok(isRetroMarker(user(0, '<command-name>/sdd-engineering:workflow-retro</command-name>')));
    assert.ok(isRetroMarker(assistant(0, 'm', [toolUse('t', 'Skill', { skill: 'sdd-engineering:workflow-retro' })])));
    assert.ok(!isRetroMarker(assistant(0, 'm', [toolUse('t', 'Skill', { skill: 'other' })])));
    assert.ok(!isRetroMarker(user(0, 'what is /workflow-retro?')));
  });

  test('cut is the last real user message at or before the last marker', async () => {
    const lines = multiMain();
    const f = tmpFile(lines);
    const cut = await findSelfCut(f);
    const idx = lines.findIndex((l) => typeof l === 'object' && l.message?.content?.includes?.('/workflow-retro'));
    assert.equal(cut.line, idx + 1);
    const viaSkill = tmpFile([user(0, 'go'), assistant(1, 'm1', [text('x')]), user(5, 'do a retro'),
      assistant(6, 'm2', [toolUse('s', 'Skill', { skill: 'workflow-retro' })])]);
    assert.equal((await findSelfCut(viaSkill)).line, 3);
    assert.equal(await findSelfCut(tmpFile([user(0, 'go')])), null);
  });
});
