// Finds the project's transcript folder, the session file and its subagent files.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CliError, EXIT } from './cli.mjs';
import { readEntries } from './parse.mjs';

export const SESSION_ID_RE = /^[A-Za-z0-9-]+$/;

/** AC-2: the cwd with every `/` replaced by `-`. */
export const projectSlug = (cwd) => cwd.replace(/\//g, '-');
/** D10 fallback: every non-alphanumeric character replaced by `-`. */
export const projectSlugLoose = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-');

export function projectDir(projectsDir, cwd) {
  const tried = [];
  for (const slug of [projectSlug(cwd), projectSlugLoose(cwd)]) {
    const dir = join(projectsDir, slug);
    if (tried.includes(dir)) continue;
    tried.push(dir);
    if (existsSync(dir) && statSync(dir).isDirectory()) return dir;
  }
  throw new CliError(`no transcript folder for this project: ${tried[0]}`, EXIT.NOT_FOUND);
}

export function checkSessionId(id) {
  if (!SESSION_ID_RE.test(id)) throw new CliError(`invalid session id: ${JSON.stringify(id)}`, EXIT.USAGE);
  return id;
}

/** Sessions in the folder, most recently modified first. */
export function listSessions(dir) {
  return readdirSync(dir)
    .filter((n) => n.endsWith('.jsonl') && SESSION_ID_RE.test(n.slice(0, -6)))
    .map((n) => {
      const file = join(dir, n);
      return { id: n.slice(0, -6), file, mtime: statSync(file).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

/** First timestamp in a transcript, reading as little as possible. */
export async function sessionStart(file) {
  for await (const { e } of readEntries(file)) {
    if (typeof e.timestamp === 'string') return e.timestamp;
  }
  return null;
}

export async function recentSessions(dir, n = 5) {
  const out = [];
  for (const s of listSessions(dir).slice(0, n)) out.push({ id: s.id, start: await sessionStart(s.file) });
  return out;
}

/** AC-2 / AC-3. Returns { id, file, latest } or throws a not-found error with the listing (AC-4). */
export async function findSession(dir, id) {
  const sessions = listSessions(dir);
  if (id == null) {
    if (!sessions.length) throw new CliError(`no sessions in ${dir}`, EXIT.NOT_FOUND);
    return { id: sessions[0].id, file: sessions[0].file, latest: true };
  }
  checkSessionId(id);
  const found = sessions.find((s) => s.id === id);
  if (!found) {
    const recent = await recentSessions(dir, 5);
    const list = recent.map((s) => `  ${s.id}  ${s.start ?? '?'}`).join('\n');
    throw new CliError(`session ${id} not found\nMost recent sessions:\n${list}`, EXIT.NOT_FOUND);
  }
  return { id: found.id, file: found.file, latest: sessions[0].id === found.id };
}

/** `<session>/subagents/agent-<agentId>.jsonl` with the optional `.meta.json` next to it. */
export function subagentFiles(dir, id) {
  const sub = join(dir, id, 'subagents');
  if (!existsSync(sub)) return [];
  return readdirSync(sub)
    .filter((n) => /^agent-[A-Za-z0-9_-]+\.jsonl$/.test(n))
    .sort()
    .map((n) => {
      const agentId = n.slice(6, -6);
      const metaFile = join(sub, `agent-${agentId}.meta.json`);
      let meta = null;
      if (existsSync(metaFile)) {
        try { meta = JSON.parse(readFileSync(metaFile, 'utf8')); } catch { meta = null; }
      }
      return { agentId, file: join(sub, n), meta };
    });
}
