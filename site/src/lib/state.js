// Search state in the page address (spec, R14).
import { TYPES } from './search.js';

export const EMPTY = { q: '', types: [], categories: [], tags: [], auto: true };

export function readState(params, known) {
  const pick = (key, allowed) => [...new Set(params.getAll(key))].filter((v) => allowed.includes(v));
  return {
    q: params.get('q') ?? '',
    types: pick('type', TYPES),
    categories: pick('category', known.categories),
    tags: pick('tag', known.tags),
    auto: params.get('auto') !== '0'
  };
}

export function writeState(state) {
  const params = new URLSearchParams();
  if (state.q) params.set('q', state.q);
  state.types.forEach((v) => params.append('type', v));
  state.categories.forEach((v) => params.append('category', v));
  state.tags.forEach((v) => params.append('tag', v));
  if (!state.auto) params.set('auto', '0');
  const query = params.toString();
  return query ? `?${query}` : '';
}
