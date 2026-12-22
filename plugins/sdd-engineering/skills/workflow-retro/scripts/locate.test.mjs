import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { checkSessionId, findSession, projectDir, projectSlug, projectSlugLoose, subagentFiles } from './lib/locate.mjs';

const ts = (s) => JSON.stringify({ type: 'user', timestamp: s, message: { content: 'x' } });

function folder() {
  const root = mkdtempSync(join(tmpdir(), 'wr-locate-'));
  const dir = join(root, '-w-repo');
  mkdirSync(dir);
  const ids = ['s-old', 's-mid', 's-new'];
  ids.forEach((id, i) => {
    const f = join(dir, `${id}.jsonl`);
    writeFileSync(f, `${ts(`2026-12-0${i + 1}T00:00:00.000Z`)}\n`);
    const d = new Date(Date.UTC(2026, 11, i + 1));
    utimesSync(f, d, d);
  });
  return { root, dir };
}

describe('locate', () => {
  test('project slug: every / becomes -, loose fallback for other characters', () => {
    assert.equal(projectSlug('/home/u/my.repo'), '-home-u-my.repo');
    assert.equal(projectSlugLoose('/home/u/my.repo'), '-home-u-my-repo');
  });

  test('project dir, with fallback and a clear failure', () => {
    const { root, dir } = folder();
    assert.equal(projectDir(root, '/w/repo'), dir);
    mkdirSync(join(root, '-w-my-repo'));
    assert.equal(projectDir(root, '/w/my.repo'), join(root, '-w-my-repo'));
    assert.throws(() => projectDir(root, '/nope'), (e) => e.code === 2);
  });

  test('latest session by mtime; explicit id; not found lists 5 recent', async () => {
    const { dir } = folder();
    assert.deepEqual(await findSession(dir), { id: 's-new', file: join(dir, 's-new.jsonl'), latest: true });
    assert.equal((await findSession(dir, 's-old')).latest, false);
    await assert.rejects(findSession(dir, 'missing'), (e) => {
      assert.equal(e.code, 2);
      assert.match(e.message, /^session missing not found/);
      assert.match(e.message, /s-new {2}2026-12-03T00:00:00.000Z/);
      return true;
    });
  });

  test('ids with path characters are rejected', async () => {
    assert.throws(() => checkSessionId('../etc'), (e) => e.code === 64);
    const { dir } = folder();
    await assert.rejects(findSession(dir, '../s-new'), (e) => e.code === 64);
  });

  test('subagent files with optional meta', () => {
    const { dir } = folder();
    const sub = join(dir, 's-new', 'subagents');
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, 'agent-a1.jsonl'), '');
    writeFileSync(join(sub, 'agent-a1.meta.json'), '{"toolUseId":"t1"}');
    writeFileSync(join(sub, 'agent-a2.jsonl'), '');
    writeFileSync(join(sub, 'notes.txt'), '');
    const files = subagentFiles(dir, 's-new');
    assert.deepEqual(files.map((f) => [f.agentId, f.meta?.toolUseId ?? null]), [['a1', 't1'], ['a2', null]]);
    assert.deepEqual(subagentFiles(dir, 's-old'), []);
  });
});
