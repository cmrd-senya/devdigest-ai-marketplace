import { artifacts } from '#catalog';
import { t } from '../i18n/index.js';
import { countText, issueUrl } from '../lib/format.js';
import { normalize } from '../lib/query.js';
import { createSearch, matchedField } from '../lib/search.js';
import { EMPTY, readState, writeState } from '../lib/state.js';

const $ = (selector) => document.querySelector(selector);
const search = createSearch(artifacts);
const list = $('#results');
const cards = new Map([...list.children].map((el) => [el.dataset.id, card(el)]));
const filters = [...document.querySelectorAll('[data-filter]')];
const panels = [...document.querySelectorAll('[data-panel]')];
const known = {
  categories: artifacts.map((a) => a.category).filter(Boolean),
  tags: artifacts.flatMap((a) => a.tags)
};

let state = EMPTY;
let autoTypes = [];

function card(el) {
  return {
    el,
    where: el.querySelector('.where'),
    fields: [...el.querySelectorAll('[data-field]')].map((node) => ({ node, name: node.dataset.field, text: node.textContent }))
  };
}

/** Marks the found words. Text goes through text nodes only: descriptions are untrusted (spec, R5). */
function highlight(node, text, words) {
  if (!words?.size) return void (node.textContent = text);
  node.replaceChildren(...text.split(/([\p{L}\p{N}]+(?:['’ʼ‘`´][\p{L}\p{N}]+)*)/u).filter(Boolean).map((part) => {
    if (!words.has(normalize(part))) return part;
    const mark = document.createElement('mark');
    mark.textContent = part;
    return mark;
  }));
}

function render() {
  const found = search(state);
  autoTypes = found.autoTypes;
  const names = (types) => types.map((type) => t(`type.many.${type}`)).join(', ');
  const hasFilters = state.types.length + state.categories.length + state.tags.length > 0;
  const n = found.results.length;

  list.replaceChildren(...found.results.map(({ artifact, fields }) => {
    const { el, where, fields: nodes } = cards.get(artifact.id);
    nodes.forEach(({ node, name, text }) => highlight(node, text, fields[name]));
    const field = matchedField(fields);
    where.textContent = field ? t(`search.match.${field}`) : '';
    return el;
  }));
  list.hidden = n === 0;

  $('#count').textContent = countText(n, found.searching || found.activeTypes.length > 0 || hasFilters);
  $('#clear').hidden = !state.q;
  $('#reset').hidden = !hasFilters;
  $('#auto').hidden = !autoTypes.length;
  $('#auto span').textContent = t('filter.auto', { types: names(autoTypes) });
  $('#auto').setAttribute('aria-label', t('filter.removeAuto', { types: names(autoTypes) }));
  $('#missed').textContent = found.missedTypes.length ? t('filter.missed', { types: names(found.missedTypes) }) : '';

  for (const el of filters) {
    const active = el.dataset.filter === 'types' ? found.activeTypes : state[el.dataset.filter];
    el.setAttribute('aria-pressed', String(active.includes(el.dataset.value)));
  }
  for (const el of panels) {
    const count = state[el.dataset.panel].length;
    const label = t(`filter.${el.dataset.panel}`);
    el.querySelector('span').textContent = count ? t('filter.withCount', { label, count }) : label;
  }

  const q = state.q.trim();
  $('#empty').hidden = n > 0;
  $('#empty h2').textContent = q ? t('empty.forQuery', { query: q }) : t('empty.forFilters');
  $('#suggest').href = issueUrl(q);
}

function update(change) {
  state = { ...state, ...change };
  history.replaceState(null, '', location.pathname + writeState(state));
  render();
}

function load() {
  state = readState(new URLSearchParams(location.search), known);
  $('#q').value = state.q;
  render();
}

function openPanel(key) {
  for (const el of panels) {
    const open = el.dataset.panel === key;
    el.setAttribute('aria-expanded', String(open));
    document.getElementById(el.getAttribute('aria-controls')).hidden = !open;
  }
}

function resetAll(change) {
  openPanel(null);
  update({ ...EMPTY, ...change });
  $('#q').value = state.q;
  $('#q').focus();
}

$('#q').addEventListener('input', (e) => update({ q: e.target.value, auto: true }));
$('#clear').addEventListener('click', () => {
  $('#q').value = '';
  update({ q: '', auto: true });
  $('#q').focus();
});
$('#auto').addEventListener('click', () => {
  update({ auto: false });
  $('#q').focus();
});
$('#reset').addEventListener('click', () => resetAll({ q: state.q, auto: state.auto }));
$('#show-all').addEventListener('click', () => resetAll());

for (const el of filters) {
  el.addEventListener('click', () => {
    const { filter, value } = el.dataset;
    // The pill switched on by the query is switched off the same way as the chip.
    if (filter === 'types' && autoTypes.includes(value)) return update({ auto: false });
    const current = state[filter];
    update({ [filter]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value] });
  });
}
for (const el of panels) {
  el.addEventListener('click', () => openPanel(el.getAttribute('aria-expanded') === 'true' ? null : el.dataset.panel));
}
window.addEventListener('popstate', load);
// Browsers may put back an old value of the field after "Back"; the address is what counts.
window.addEventListener('pageshow', () => { if ($('#q').value !== state.q) $('#q').value = state.q; });

load();
