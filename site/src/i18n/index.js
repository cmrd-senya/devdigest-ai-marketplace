// All interface texts live in uk.json. Components only refer to them by key.
import messages from './uk.json' with { type: 'json' };

export const LOCALE = 'uk';
const pluralRules = new Intl.PluralRules(LOCALE);

/**
 * Text by key, with {placeholders} filled in: t('artifact.version', { version: '1.0.0' }).
 * A message with plural forms (one, few, many) is chosen by params.count.
 */
export function t(key, params = {}) {
  let message = key.split('.').reduce((node, part) => node?.[part], messages);
  if (typeof message === 'object' && 'count' in params) message = message[pluralRules.select(params.count)];
  if (typeof message !== 'string') throw new Error(`No text for "${key}"`);
  return message.replace(/\{(\w+)\}/g, (_, name) => {
    if (!(name in params)) throw new Error(`"${key}" needs "${name}"`);
    return params[name];
  });
}
