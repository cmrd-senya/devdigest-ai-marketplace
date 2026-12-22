import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildIndex } from '../scripts/build-index.mjs';
import { countText, issueUrl } from '../src/lib/format.js';
import { parseQuery } from '../src/lib/query.js';
import { createSearch, matchedField } from '../src/lib/search.js';
import { readState, writeState } from '../src/lib/state.js';

const { artifacts } = buildIndex(new URL('./fixtures/catalog', import.meta.url).pathname).index;
const real = buildIndex(new URL('../..', import.meta.url).pathname).index.artifacts;
const search = createSearch(artifacts);
const names = (found) => found.results.map((r) => r.artifact.name);
const types = (found) => [...new Set(found.results.map((r) => r.artifact.type))];

test('an empty query shows everything, plugins first', () => {
  const found = search({ q: '  ' });
  assert.equal(found.results.length, artifacts.length);
  assert.equal(found.results[0].artifact.type, 'plugin');
  assert.equal(found.searching, false);
  assert.equal(search({ q: 'мені треба' }).results.length, artifacts.length);
});

for (const q of ['мені треба скіл для створення плагіна', 'створити плагін', 'scaffold', 'scafold']) {
  test(`"${q}" finds new-plugin among the first three`, () => {
    for (const list of [artifacts, real]) assert.ok(names(createSearch(list)({ q })).slice(0, 3).includes('new-plugin'));
  });
}

test('a type word switches the filter on, and it can be removed', () => {
  const found = search({ q: 'скіл' });
  assert.deepEqual(types(found), ['skill']);
  assert.deepEqual(found.autoTypes, ['skill']);
  assert.equal(search({ q: 'скіл', auto: false }).results.length, artifacts.length);
  assert.deepEqual(types(search({ q: 'агенти або хуки' })), ['agent', 'hook']);
});

test('"плагін" is a word, not a filter', () => {
  const found = search({ q: 'створити плагін' });
  assert.deepEqual(found.activeTypes, []);
});

test('a type filter that would hide everything is not applied', () => {
  const found = search({ q: 'хук для документації' });
  assert.deepEqual(found.missedTypes, ['hook']);
  assert.deepEqual(found.activeTypes, []);
  assert.ok(found.results.length);
});

test('a type chosen by hand wins over the query', () => {
  const found = search({ q: 'скіл', types: ['agent'] });
  assert.deepEqual(types(found), ['agent']);
  assert.deepEqual(found.autoTypes, []);
});

test('filters: "or" inside one, "and" between them', () => {
  const some = search({ categories: ['security', 'testing'] });
  assert.deepEqual([...new Set(some.results.map((r) => r.artifact.category))].sort(), ['security', 'testing']);
  assert.deepEqual(types(search({ categories: ['security', 'testing'], types: ['mcp'] })), ['mcp']);
  assert.equal(search({ categories: ['testing'], tags: ['docs'] }).results.length, 0);
});

test('more matched words rank higher; a name outranks a description', () => {
  assert.equal(names(search({ q: 'audit dependencies' }))[0], 'audit');
  const found = search({ q: 'coverage' });
  assert.equal(found.results[0].artifact.name, 'coverage');
  assert.equal(matchedField(found.results[0].fields), 'name');
});

test('typos count only from five letters', () => {
  assert.ok(names(search({ q: 'securty' })).includes('security-guard'));
  assert.equal(search({ q: 'dacs' }).results.length, 0);
});

test('typing the main query never flashes "nothing found"', () => {
  const q = 'мені треба скіл для створення плагіна';
  for (let i = 1; i <= q.length; i++) assert.ok(search({ q: q.slice(0, i) }).results.length, q.slice(0, i));
});

test('a stem counts as a synonym while it is typed; apostrophes are unified', () => {
  assert.deepEqual(parseQuery('плагінів').terms[0].synonyms, ['plugin']);
  assert.deepEqual(parseQuery('рев’ю').terms[0].synonyms, ['review']);
  assert.ok(search({ q: 'створ' }).searching);
});

test('nothing found', () => {
  assert.equal(search({ q: 'рахунки у PDF & Excel #1' }).results.length, 0);
});

test('the issue link keeps the whole query', () => {
  const url = new URL(issueUrl('рахунки & звіти #1 + 100%'));
  assert.equal(url.pathname, '/cmrd-senya/devdigest-ai-marketplace/issues/new');
  assert.equal(url.hash, '');
  assert.equal(url.searchParams.get('title'), 'Запит на плагін: рахунки & звіти #1 + 100%');
  assert.match(url.searchParams.get('body'), /рахунки & звіти #1 \+ 100%/);
});

test('the state survives a trip through the address', () => {
  const known = { categories: ['security'], tags: ['a&b', 'c'] };
  const state = { q: 'хук & #', types: ['skill', 'mcp'], categories: ['security'], tags: ['a&b'], auto: false };
  assert.deepEqual(readState(new URLSearchParams(writeState(state)), known), state);
  assert.deepEqual(readState(new URLSearchParams('type=nope&category=nope'), known).types, []);
});

test('plural forms', () => {
  assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 111].map((n) => countText(n, true).split(' ')[1]),
    ['результат', 'результати', 'результатів', 'результатів', 'результатів', 'результат', 'результати', 'результатів']);
});

test('300 artifacts are searched in under 100 ms', () => {
  const many = Array.from({ length: 300 }, (_, i) => ({ ...artifacts[i % artifacts.length], id: String(i) }));
  const find = createSearch(many);
  find({ q: 'warm up' });
  const start = performance.now();
  find({ q: 'мені треба скіл для створення плагіна' });
  assert.ok(performance.now() - start < 100);
});
