// Builds the public index of the marketplace.
//
// Everything this file returns ends up on a public site, so it works as an allowlist:
// each published field is copied by name (docs/specs/catalog-site.md, section 2).
// Never spread a source object into the result.
//
// Usage: node scripts/build-index.mjs
//   CATALOG_ROOT  repository to read (default: the parent of site/)
//   CATALOG_FILE  where to write the index (default: src/data/catalog.json)

import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDocument } from 'yaml';

const MANIFEST = '.claude-plugin/plugin.json';
const CATALOG = '.claude-plugin/marketplace.json';

// Components the site cannot show yet. Some of them run code, so skipping them silently
// would make "What runs on your machine" lie. The build stops instead.
const UNSUPPORTED_KEYS = ['outputStyles', 'workflows', 'channels', 'themes', 'monitors', 'types'];
const UNSUPPORTED_EXPERIMENTAL = ['themes', 'monitors'];
const UNSUPPORTED_DIRS = ['output-styles', 'workflows', 'themes', 'monitors'];
const COMPONENT_KEYS = ['skills', 'commands', 'agents', 'hooks', 'mcpServers', 'lspServers', 'experimental', ...UNSUPPORTED_KEYS];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const asList = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function buildIndex(root) {
  root = realpathSync(root);
  const warnings = [];
  const catalog = readJson(root, CATALOG);
  if (!isObject(catalog) || !Array.isArray(catalog.plugins)) throw new Error(`${CATALOG}: "plugins" must be an array`);

  const plugins = catalog.plugins.map((entry, i) => readPlugin(root, entry, i, warnings));
  assertUnique(plugins.map((p) => p.name), CATALOG);

  const artifacts = [];
  for (const { name, description, version, category, tags, path, components } of plugins) {
    const shared = { plugin: name, version, category, tags };
    artifacts.push({ id: name, type: 'plugin', name, description, ...shared, path });
    for (const c of components) {
      const artifact = { id: `${name}/${c.type}/${c.name}`, type: c.type, name: c.name, description: c.description, ...shared, path: c.path };
      if (c.type === 'hook') artifact.count = c.count;
      artifacts.push(artifact);
    }
  }
  assertUnique(artifacts.map((a) => a.id), CATALOG);
  return { index: { artifacts, plugins }, warnings };
}

function readPlugin(root, entry, i, warnings) {
  if (!isObject(entry)) throw new Error(`${CATALOG}: plugins[${i}] must be an object`);
  const name = entry.name;
  if (typeof name !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
    throw new Error(`${CATALOG}: plugins[${i}].name must be kebab-case`);
  }
  if (typeof entry.source !== 'string' || !entry.source.startsWith('./')) {
    throw new Error(`${CATALOG}: ${name}: only a "./..." source is supported`);
  }
  for (const key of COMPONENT_KEYS) {
    if (key in entry) throw new Error(`${CATALOG}: ${name}: "${key}" in a catalog entry is not supported, declare it in plugin.json`);
  }

  const dir = resolve(root, entry.source);
  if (!existsSync(dir) || !inside(root, realpathSync(dir))) throw new Error(`${CATALOG}: ${name}: directory ${entry.source} not found in the repository`);
  const plugin = { root, dir, rel: (file) => relative(root, file).split(sep).join('/') };
  const manifestFile = join(dir, MANIFEST);
  const manifestPath = plugin.rel(manifestFile);
  const manifest = readJson(root, manifestPath);
  if (!isObject(manifest)) throw new Error(`${manifestPath}: must be an object`);
  rejectUnsupported(plugin, manifest, manifestPath);

  const ctx = { ...plugin, manifest, manifestPath, warnings };
  const { hooks, sources: hookPaths } = readHooks(ctx);
  const { servers, sources: mcpPaths } = readMcp(ctx);
  const components = [...readSkills(ctx), ...readCommands(ctx), ...readAgents(ctx), ...hooks, ...servers];
  const has = (file) => existsSync(join(dir, file));

  return {
    name,
    description: text(entry.description, `${CATALOG}: ${name}: description`, warnings),
    version: optionalString(manifest.version, `${manifestPath}: version`),
    category: optionalString(entry.category, `${CATALOG}: ${name}: category`),
    tags: [...new Set([
      ...strings(entry.tags, `${CATALOG}: ${name}: tags`),
      ...strings(manifest.keywords, `${manifestPath}: keywords`)
    ])],
    engines: isObject(entry.engines) ? optionalString(entry.engines['claude-code'], `${CATALOG}: ${name}: engines`) : null,
    dependencies: asList(manifest.dependencies).map((d) => dependencyName(d, manifestPath)),
    path: plugin.rel(dir),
    readme: has('README.md'),
    changelog: has('CHANGELOG.md'),
    components,
    runs: {
      hookPaths,
      mcpPaths,
      lsp: has('.lsp.json') || manifest.lspServers !== undefined,
      scripts: has('scripts'),
      bin: has('bin')
    }
  };
}

function rejectUnsupported({ dir, rel }, manifest, manifestPath) {
  for (const key of UNSUPPORTED_KEYS) {
    if (key in manifest) throw new Error(`${manifestPath}: the catalog site does not support "${key}" yet`);
  }
  for (const key of UNSUPPORTED_EXPERIMENTAL) {
    if (isObject(manifest.experimental) && key in manifest.experimental) {
      throw new Error(`${manifestPath}: the catalog site does not support "experimental.${key}" yet`);
    }
  }
  for (const name of UNSUPPORTED_DIRS) {
    if (existsSync(join(dir, name))) throw new Error(`${rel(join(dir, name))}: the catalog site does not support this component yet`);
  }
}

// --- Components ------------------------------------------------------------------

function readSkills(ctx) {
  const files = new Set();
  const scan = (dir) => {
    if (existsSync(join(dir, 'SKILL.md'))) return void files.add(join(dir, 'SKILL.md'));
    for (const name of list(dir)) {
      if (existsSync(join(dir, name, 'SKILL.md'))) files.add(join(dir, name, 'SKILL.md'));
    }
  };
  const defaultDir = join(ctx.dir, 'skills');
  if (existsSync(defaultDir)) scan(defaultDir);
  else if (ctx.manifest.skills === undefined && existsSync(join(ctx.dir, 'SKILL.md'))) files.add(join(ctx.dir, 'SKILL.md'));

  for (const path of asList(ctx.manifest.skills)) {
    const dir = componentPath(ctx, 'skills', path);
    if (!statSync(dir).isDirectory()) throw new Error(`${ctx.manifestPath}: skills: ${path} is not a directory`);
    scan(dir);
  }
  return [...files].map((file) => markdown(ctx, 'skill', file, basename(dirname(file))));
}

function readCommands(ctx) {
  const declared = ctx.manifest.commands;
  if (isObject(declared)) {
    return Object.entries(declared).map(([name, command]) => {
      const where = `${ctx.manifestPath}: commands.${name}`;
      if (!isObject(command) || (typeof command.source === 'string') === (typeof command.content === 'string')) {
        throw new Error(`${where}: expected either "source" or "content"`);
      }
      const found = command.source === undefined
        ? { type: 'skill', description: text(command.description, `${where}: description`, ctx.warnings), path: ctx.manifestPath }
        : markdown(ctx, 'skill', componentPath(ctx, `commands.${name}`, command.source), name, command.description);
      return { ...found, name };
    });
  }
  const paths = declared === undefined
    ? [join(ctx.dir, 'commands')].filter(existsSync)
    : asList(declared).map((path) => componentPath(ctx, 'commands', path));
  return markdownFiles(ctx, paths).map((file) => markdown(ctx, 'skill', file, basename(file, '.md')));
}

function readAgents(ctx) {
  const declared = ctx.manifest.agents;
  const paths = declared === undefined
    ? [join(ctx.dir, 'agents')].filter(existsSync)
    : asList(declared).map((path) => componentPath(ctx, 'agents', path));
  return markdownFiles(ctx, paths).map((file) => markdown(ctx, 'agent', file, basename(file, '.md')));
}

function markdownFiles(ctx, paths) {
  const files = new Set();
  for (const path of paths) {
    if (!statSync(path).isDirectory()) {
      if (!path.endsWith('.md')) throw new Error(`${ctx.rel(path)}: expected a .md file`);
      files.add(path);
      continue;
    }
    for (const name of list(path)) {
      const file = join(path, name);
      if (statSync(file).isDirectory()) throw new Error(`${ctx.rel(file)}: subdirectories are not supported here`);
      if (name.endsWith('.md')) files.add(file);
    }
  }
  return [...files];
}

function markdown(ctx, type, file, fallbackName, description) {
  const path = ctx.rel(file);
  const meta = frontmatter(readInside(ctx.dir, file, path), path);
  return {
    type,
    name: optionalString(meta.name, `${path}: name`) ?? fallbackName,
    description: text(description ?? meta.description, `${path}: description`, ctx.warnings),
    path
  };
}

function readHooks(ctx) {
  const events = new Map();
  const sources = [];
  const add = (map, path) => {
    if (!isObject(map)) throw new Error(`${path}: hooks must map event names to arrays`);
    for (const [event, matchers] of Object.entries(map)) {
      if (!/^[A-Za-z]+$/.test(event)) throw new Error(`${path}: unexpected hook event name`);
      if (!Array.isArray(matchers) || !matchers.every((m) => isObject(m) && Array.isArray(m.hooks))) {
        throw new Error(`${path}: ${event}: expected an array of { matcher, hooks: [] }`);
      }
      const count = matchers.reduce((sum, m) => sum + m.hooks.length, 0);
      if (!count) continue;
      const known = events.get(event);
      if (known) known.count += count;
      else events.set(event, { type: 'hook', name: event, description: null, path, count });
      if (!sources.includes(path)) sources.push(path);
    }
  };
  const addFile = (file) => {
    const path = ctx.rel(file);
    const json = readJson(ctx.root, path, ctx.dir);
    if (!isObject(json) || !isObject(json.hooks)) throw new Error(`${path}: expected a top-level "hooks" object`);
    add(json.hooks, path);
  };

  const defaultFile = join(ctx.dir, 'hooks/hooks.json');
  if (existsSync(defaultFile)) addFile(defaultFile);
  for (const item of asList(ctx.manifest.hooks)) {
    if (isObject(item)) add(item, ctx.manifestPath);
    else {
      const file = componentPath(ctx, 'hooks', item);
      if (file !== defaultFile) addFile(file);
    }
  }
  return { hooks: [...events.values()], sources };
}

function readMcp(ctx) {
  const servers = new Map();
  const add = (map, path) => {
    if (!isObject(map) || !Object.values(map).every(isObject)) throw new Error(`${path}: MCP servers must map names to objects`);
    for (const name of Object.keys(map)) servers.set(name, { type: 'mcp', name, description: null, path });
  };
  const addFile = (file) => {
    const path = ctx.rel(file);
    const json = readJson(ctx.root, path, ctx.dir);
    add(isObject(json) && 'mcpServers' in json ? json.mcpServers : json, path);
  };

  const defaultFile = join(ctx.dir, '.mcp.json');
  if (existsSync(defaultFile)) addFile(defaultFile);
  for (const item of asList(ctx.manifest.mcpServers)) {
    if (isObject(item)) add(item, ctx.manifestPath);
    else if (typeof item === 'string' && item.endsWith('.json')) addFile(componentPath(ctx, 'mcpServers', item));
    else throw new Error(`${ctx.manifestPath}: mcpServers: the catalog site does not support MCP bundles`);
  }
  return { servers: [...servers.values()], sources: [...new Set([...servers.values()].map((s) => s.path))] };
}

// --- Values ------------------------------------------------------------------------

function text(value, where, warnings) {
  const result = optionalString(value, where);
  if (result === null) warnings.push(`${where} is missing`);
  return result;
}

function optionalString(value, where) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new Error(`${where} must be a string`);
  return value.trim() || null;
}

function strings(value, where) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) throw new Error(`${where} must be an array of strings`);
  return value;
}

function dependencyName(dependency, where) {
  const name = isObject(dependency) ? dependency.name : dependency;
  if (typeof name !== 'string') throw new Error(`${where}: dependencies: expected a name or an object with a name`);
  return name.split('@')[0];
}

function assertUnique(values, where) {
  const seen = new Set();
  for (const value of values) {
    if (seen.has(value)) throw new Error(`${where}: "${value}" is declared twice`);
    seen.add(value);
  }
}

// --- Files -------------------------------------------------------------------------

const inside = (parent, path) => path === parent || path.startsWith(parent + sep);
const list = (dir) => readdirSync(dir).filter((name) => !name.startsWith('.')).sort(byName);

function componentPath(ctx, key, path) {
  const where = `${ctx.manifestPath}: ${key}`;
  if (typeof path !== 'string') throw new Error(`${where}: expected a path`);
  if (path !== '.' && !path.startsWith('./')) throw new Error(`${where}: a path must start with "./"`);
  const file = resolve(ctx.dir, path);
  if (!inside(ctx.dir, file)) throw new Error(`${where}: the path leaves the plugin directory`);
  if (!existsSync(file)) throw new Error(`${where}: ${path} not found`);
  return file;
}

/** Reads a file and refuses a symlink that leaves the directory. */
function readInside(dir, file, path) {
  if (!existsSync(file)) throw new Error(`${path}: not found`);
  if (!inside(realpathSync(dir), realpathSync(file))) throw new Error(`${path}: a symlink leaves the plugin directory`);
  return readFileSync(file, 'utf8');
}

// Parser messages quote the source, so errors name only the file.
function readJson(root, path, within = root) {
  const source = readInside(within, join(root, path), path);
  try {
    return JSON.parse(source);
  } catch {
    throw new Error(`${path}: invalid JSON`);
  }
}

function frontmatter(source, path) {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?\n)?---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!match) {
    if (/^\uFEFF?---[ \t]*\r?\n/.test(source)) throw new Error(`${path}: the frontmatter is not closed`);
    return {};
  }
  const doc = parseDocument(match[1] ?? '', { prettyErrors: false });
  if (doc.errors.length) throw new Error(`${path}: invalid frontmatter (${doc.errors[0].code})`);
  const data = doc.toJS() ?? {};
  if (!isObject(data)) throw new Error(`${path}: the frontmatter must be a map`);
  return data;
}

// --- CLI ---------------------------------------------------------------------------

/** Builds the index and writes it for the site. Throws if the catalog is invalid. */
export function writeIndex() {
  const site = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const out = resolve(process.env.CATALOG_FILE ?? join(site, 'src/data/catalog.json'));
  const { index, warnings } = buildIndex(process.env.CATALOG_ROOT ?? resolve(site, '..'));
  for (const warning of warnings) console.warn(`${process.env.GITHUB_ACTIONS ? '::warning::' : 'WARN: '}${warning}`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(index, null, 2) + '\n');
  console.log(`Indexed ${index.artifacts.length} artifacts from ${index.plugins.length} plugins`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    writeIndex();
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exit(1);
  }
}
