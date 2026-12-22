import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { t } from '../src/i18n/index.js';
import messages from '../src/i18n/uk.json' with { type: 'json' };

const SRC = new URL('../src', import.meta.url).pathname;
const code = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(astro|js)$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .map((file) => ({ file: relative(SRC, file), text: readFileSync(file, 'utf8') }));

const FORMS = 'one,few,many';
const keysOf = (node, prefix = '') => Object.entries(node).flatMap(([name, value]) =>
  typeof value === 'string' || Object.keys(value).join() === FORMS ? [prefix + name] : keysOf(value, `${prefix}${name}.`));
const keys = keysOf(messages);

test('interface texts are only in src/i18n/uk.json', () => {
  const hardcoded = code.flatMap(({ file, text }) => text.split('\n')
    .map((line, i) => `${file}:${i + 1}: ${line.trim()}`)
    .filter((_, i) => /\p{Script=Cyrillic}/u.test(text.split('\n')[i])));
  assert.deepEqual(hardcoded, []);
});

test('every key in the code has a text, and every text is used', () => {
  // t('a.b') and t(`a.${x}`); the second one stands for every key with that prefix.
  const used = code.flatMap(({ text }) => [...text.matchAll(/(?<!\w)t\((?:[^()'`]*\? )?(['`])([\w.]+)(\$\{)?/g)].map((m) => ({ key: m[2], prefix: Boolean(m[3]) })));
  const alternatives = code.flatMap(({ text }) => [...text.matchAll(/t\([^()]*? : '([\w.]+)'/g)].map((m) => ({ key: m[1], prefix: false })));
  const all = [...used, ...alternatives];
  const matches = (use, key) => (use.prefix ? key.startsWith(use.key) : key === use.key);
  assert.deepEqual(all.filter((use) => !keys.some((key) => matches(use, key))), []);
  assert.deepEqual(keys.filter((key) => !all.some((use) => matches(use, key))), []);
});

test('a missing key or placeholder is an error, not an empty text', () => {
  assert.throws(() => t('no.such.key'), /No text for "no\.such\.key"/);
  assert.throws(() => t('artifact.version'), /needs "version"/);
});
