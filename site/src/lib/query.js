// Turns a query in plain language into search terms and a type filter (spec, R9–R11).
import words from '../data/query-words.json' with { type: 'json' };
import synonyms from '../data/synonyms.json' with { type: 'json' };

const STOP_WORDS = new Set(words.stopWords);
const TYPE_STEMS = Object.entries(words.typeStems);
const LONGEST_ENDING = 3; // for case endings, but not for "skillfully"

const STEMS = Object.keys(synonyms).sort((a, b) => b.length - a.length);
const DICTIONARY = [...STOP_WORDS, ...TYPE_STEMS.map(([stem]) => stem), ...STEMS];

export const normalize = (word) => word.toLowerCase().replace(/[’ʼ‘`´]/g, "'");

/** Words of a text, lowercased. A hyphen separates words. */
export function tokenize(text) {
  return normalize(text).match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];
}

/** @returns {{ types: string[], terms: { word: string, synonyms: string[], unfinished: boolean }[] }} */
export function parseQuery(query) {
  const tokens = tokenize(query);
  const types = new Set();
  const terms = new Map();

  tokens.forEach((word, i) => {
    if (STOP_WORDS.has(word)) return;
    const type = TYPE_STEMS.find(([stem]) => word.startsWith(stem) && word.length - stem.length <= LONGEST_ENDING);
    if (type) return void types.add(type[1]);
    const stem = STEMS.find((s) => word.startsWith(s));
    terms.set(word, {
      word,
      synonyms: stem ? synonyms[stem] : [],
      // The start of a known word: must not flash "nothing found" while the person types.
      unfinished: i === tokens.length - 1 && /[\p{L}\p{N}]$/u.test(query) && DICTIONARY.some((d) => d.startsWith(word))
    });
  });
  return { types: [...types], terms: [...terms.values()] };
}
