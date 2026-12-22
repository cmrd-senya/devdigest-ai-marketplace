// Texts and links shared by the pages and the browser script.
import { t } from '../i18n/index.js';

export const REPO = 'cmrd-senya/devdigest-ai-marketplace';
export const REPO_URL = `https://github.com/${REPO}`;
export const MARKETPLACE = 'devdigest-ai';

/** Card text of an artifact, or null when it has no description. */
export function describe({ type, description, count }) {
  if (type === 'hook') return t('artifact.hooks', { count });
  if (type === 'mcp') return t('artifact.mcpServer');
  return description;
}

export const countText = (count, filtered) => t(filtered ? 'search.results' : 'search.all', { count });

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');
export const fileUrl = (path) => `${REPO_URL}/blob/main/${encodePath(path)}`;
export const treeUrl = (path) => `${REPO_URL}/tree/main/${encodePath(path)}`;

/** Element id of a component on its plugin page. */
export const anchor = ({ type, name }) => `${type}-${encodeURIComponent(name)}`;

export const pageUrl = (base, artifact) =>
  `${base}plugins/${artifact.plugin}/${artifact.type === 'plugin' ? '' : '#' + anchor(artifact)}`;

export function issueUrl(query) {
  const title = query ? t('issue.titleWithQuery', { query }) : t('issue.title');
  const body = query ? t('issue.bodyWithQuery', { query }) : t('issue.body');
  return `${REPO_URL}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
