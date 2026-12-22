// Number, time and table formatting for the report and the digest.

export const fmtInt = (n) => (n == null || !Number.isFinite(n) ? '–' : Math.round(n).toLocaleString('en-US'));

export function fmtUsd(n) {
  if (n == null || !Number.isFinite(n)) return '–';
  if (n !== 0 && Math.abs(n) < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

export const fmtPct = (x) => (x == null || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(1)}%`);

export function fmtDur(ms) {
  if (ms == null || !Number.isFinite(ms)) return '–';
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

export const fmtTime = (ms) => (ms == null || !Number.isFinite(ms) ? '?' : `${new Date(ms).toISOString().replace('T', ' ').slice(0, 19)}Z`);
export const fmtClock = (ms) => (ms == null || !Number.isFinite(ms) ? '?' : new Date(ms).toISOString().slice(11, 19));

const cell = (v) => String(v ?? '–').replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function table(headers, rows) {
  if (!rows.length) return '_None._';
  return [
    `| ${headers.map(cell).join(' | ')} |`,
    `|${headers.map(() => '---').join('|')}|`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n');
}
