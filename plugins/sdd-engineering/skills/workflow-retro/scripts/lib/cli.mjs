// Small CLI helpers (same shape as pr-self-review's; skills share nothing at runtime).
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const EXIT = { OK: 0, NOT_FOUND: 2, USAGE: 64, INTERNAL: 70 };

export class CliError extends Error {
  constructor(message, code = EXIT.USAGE) {
    super(message);
    this.code = code;
  }
}

export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  return pathToFileURL(realpathSync(process.argv[1])).href === metaUrl;
}

export function readJson(path) {
  return JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8'));
}

export function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function fail(message, code = EXIT.USAGE) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}
