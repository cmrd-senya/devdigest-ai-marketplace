// Texts and links shared by the pages and the browser script.
export const REPO = 'cmrd-senya/devdigest-ai-marketplace';
export const REPO_URL = `https://github.com/${REPO}`;
export const MARKETPLACE = 'devdigest-ai';

export const TYPE_ONE = { plugin: 'плагін', skill: 'skill', agent: 'агент', hook: 'хук', mcp: 'MCP' };
export const TYPE_MANY = { plugin: 'Плагіни', skill: 'Skills', agent: 'Агенти', hook: 'Хуки', mcp: 'MCP' };
export const MATCH_LABEL = { name: 'збіг у назві', tags: 'збіг у тегах', text: 'збіг в описі', meta: 'збіг у плагіні або категорії' };

export function plural(n, one, few, many) {
  const d = n % 10, h = n % 100;
  if (d === 1 && h !== 11) return one;
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

/** Card text of an artifact, or null when it has no description. */
export function describe({ type, description, count }) {
  if (type === 'hook') return `${count} ${plural(count, 'хук', 'хуки', 'хуків')} на цій події`;
  if (type === 'mcp') return 'MCP-сервер';
  return description;
}

export const countText = (n, filtered) =>
  filtered ? `${n} ${plural(n, 'результат', 'результати', 'результатів')}` : `Увесь каталог: ${n}`;

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');
export const fileUrl = (path) => `${REPO_URL}/blob/main/${encodePath(path)}`;
export const treeUrl = (path) => `${REPO_URL}/tree/main/${encodePath(path)}`;

/** Element id of a component on its plugin page. */
export const anchor = ({ type, name }) => `${type}-${encodeURIComponent(name)}`;

export const pageUrl = (base, artifact) =>
  `${base}plugins/${artifact.plugin}/${artifact.type === 'plugin' ? '' : '#' + anchor(artifact)}`;

export function issueUrl(query) {
  const title = query ? `Запит на плагін: ${query}` : 'Запит на плагін';
  const body = `${query ? `Шукали в каталозі: ${query}\n\n` : ''}Що має робити плагін:\n`;
  return `${REPO_URL}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
