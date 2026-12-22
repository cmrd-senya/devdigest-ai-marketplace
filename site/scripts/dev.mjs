// Local development server. Shows the real plugins of this repository and rebuilds the index
// when plugins/ or marketplace.json change.
//
// Usage: npm run dev [-- --port 3000]
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { writeIndex } from './build-index.mjs';

const site = resolve(fileURLToPath(import.meta.url), '../..');
const root = resolve(site, '..');
const { values } = parseArgs({ options: { port: { type: 'string', default: '4321' } } });

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 23)) {
  console.error(`ERROR: Node.js ${process.versions.node} is too old for Astro. Run "nvm use" in site/.`);
  process.exit(1);
}

function rebuild() {
  try {
    writeIndex();
    return true;
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    return false;
  }
}

if (!rebuild()) process.exit(1);

const { dev } = await import('astro');
const server = await dev({ root: site, server: { port: Number(values.port) } });

const sources = [resolve(root, 'plugins'), resolve(root, '.claude-plugin')];
let timer;
server.watcher.add(sources);
server.watcher.on('all', (event, file) => {
  if (!sources.some((dir) => resolve(file).startsWith(dir))) return;
  clearTimeout(timer);
  timer = setTimeout(rebuild, 100); // one rebuild for a burst of changes, such as git checkout
});
