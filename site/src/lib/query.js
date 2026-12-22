// Turns a query in plain language into search terms and a type filter (spec, R9–R11).
import synonyms from '../data/synonyms.json' with { type: 'json' };

const STOP_WORDS = new Set((
  'мені нам я ми є це цей треба потрібен потрібна потрібно потрібні хочу хочемо можна дай покажи знайди щось якийсь ' +
  'для щоб що і й та або чи у в на з із зі до від по про як який яка яке які ' +
  'i we need want a an the for to me my with of and or in on is that some find show please'
).split(' '));

const TYPE_STEMS = [
  ['скіл', 'skill'], ['skill', 'skill'],
  ['агент', 'agent'], ['agent', 'agent'],
  ['хук', 'hook'], ['hook', 'hook'],
  ['mcp', 'mcp']
];
const LONGEST_ENDING = 3; // "скілами", but not "skillfully"

const STEMS = Object.keys(synonyms).sort((a, b) => b.length - a.length);
const DICTIONARY = [...STOP_WORDS, ...TYPE_STEMS.map(([stem]) => stem), ...STEMS];

export const normalize = (word) => word.toLowerCase().replace(/[’ʼ‘`´]/g, "'");

/** Words of a text, lowercased. A hyphen separates words. */
export function tokenize(text) {
  return normalize(text).match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];
}

/** @returns {{ types: string[], terms: { word: string, synonyms: string[], unfinished: boolean }[] }} */
export function parseQuery(query) {
  const words = tokenize(query);
  const types = new Set();
  const terms = new Map();

  words.forEach((word, i) => {
    if (STOP_WORDS.has(word)) return;
    const type = TYPE_STEMS.find(([stem]) => word.startsWith(stem) && word.length - stem.length <= LONGEST_ENDING);
    if (type) return void types.add(type[1]);
    const stem = STEMS.find((s) => word.startsWith(s));
    terms.set(word, {
      word,
      synonyms: stem ? synonyms[stem] : [],
      // "ме" on the way to "мені": must not flash "nothing found" while the person types.
      unfinished: i === words.length - 1 && /[\p{L}\p{N}]$/u.test(query) && DICTIONARY.some((d) => d.startsWith(word))
    });
  });
  return { types: [...types], terms: [...terms.values()] };
}
