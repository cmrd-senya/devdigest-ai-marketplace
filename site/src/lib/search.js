// Search over the index (spec, R6–R10). Runs in the browser and in tests.
import MiniSearch from 'minisearch';
import { describe } from './format.js';
import { parseQuery, tokenize } from './query.js';

export const TYPES = ['plugin', 'skill', 'agent', 'hook', 'mcp'];

const BOOST = { name: 8, tags: 5, text: 3, meta: 1 };
const FIELDS = Object.keys(BOOST);
const SYNONYM_BOOST = Object.fromEntries(FIELDS.map((f) => [f, BOOST[f] * 0.6]));
const FUZZY_FROM = 5;

export function createSearch(artifacts) {
  const all = [...artifacts].sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type));
  const order = new Map(all.map((a, i) => [a.id, i]));
  const engine = new MiniSearch({ fields: FIELDS, tokenize, processTerm: (term) => term });
  engine.addAll(all.map((a) => ({
    id: a.id,
    name: a.name,
    tags: a.tags.join(' '),
    text: a.type === 'hook' ? '' : describe(a) ?? '', // "1 хук на цій події" must not answer to "1"
    meta: `${a.plugin} ${a.category ?? ''}`
  })));

  const lookup = (term) => engine.search({
    combineWith: 'OR',
    queries: [
      { queries: [term.word], prefix: true, fuzzy: term.word.length >= FUZZY_FROM ? 1 : false, boost: BOOST },
      ...term.synonyms.map((synonym) => ({ queries: [synonym], prefix: true, boost: SYNONYM_BOOST }))
    ]
  });

  /** id → { matched, score, fields }, where fields maps a field to the words found in it. */
  function collect(hitsByTerm) {
    const found = new Map();
    for (const hit of hitsByTerm.flat()) {
      const entry = found.get(hit.id) ?? { matched: 0, score: 0, fields: {} };
      entry.matched += 1;
      entry.score += hit.score;
      for (const [word, fields] of Object.entries(hit.match)) {
        for (const field of fields) (entry.fields[field] ??= new Set()).add(word);
      }
      found.set(hit.id, entry);
    }
    return found;
  }

  /**
   * @param {{ q?: string, types?: string[], categories?: string[], tags?: string[], auto?: boolean }} state
   *   auto: false when the person removed the type filter taken from the query
   */
  return function search({ q = '', types = [], categories = [], tags = [], auto = true }) {
    const query = parseQuery(q);
    const hits = query.terms
      .map((term) => ({ term, hits: lookup(term) }))
      .filter(({ term, hits }) => hits.length || !term.unfinished)
      .map(({ hits }) => hits);
    const searching = hits.length > 0;
    const found = collect(hits);

    const candidates = all.filter((a) =>
      (!searching || found.has(a.id)) &&
      (!categories.length || categories.includes(a.category)) &&
      (!tags.length || a.tags.some((t) => tags.includes(t))));

    const wanted = auto && !types.length ? query.types : [];
    const applied = wanted.length > 0 && candidates.some((a) => wanted.includes(a.type));
    const active = types.length ? types : applied ? wanted : [];

    const results = candidates
      .filter((a) => !active.length || active.includes(a.type))
      .map((artifact) => ({ artifact, matched: 0, score: 0, fields: {}, ...found.get(artifact.id) }))
      .sort((a, b) => b.matched - a.matched || b.score - a.score || order.get(a.artifact.id) - order.get(b.artifact.id));

    return {
      results,
      searching,
      activeTypes: active,
      autoTypes: applied ? wanted : [],
      // The query named a type, but the filter would have hidden everything.
      missedTypes: wanted.length && !applied && results.length ? wanted : []
    };
  };
}

/** The most important field that matched, for "збіг у назві" on a card. */
export const matchedField = (fields) => FIELDS.find((f) => fields[f]?.size) ?? null;
