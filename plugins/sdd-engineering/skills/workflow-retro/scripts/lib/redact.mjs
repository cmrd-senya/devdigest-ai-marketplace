// Secret redaction (AC-42), excerpts (AC-44) and the sensitive-call check (AC-43).

export const REDACTED = '[REDACTED]';

// Fixed list, applied in this order. Each entry: [name, regex, replacer].
export const REDACT_PATTERNS = [
  ['pem', /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?(?:-----END [A-Z0-9 ]+-----|$)/g, () => REDACTED],
  ['name-value', /\b([A-Za-z0-9_.-]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Za-z0-9_.-]*)(\s*=\s*)("[^"\n]*"|'[^'\n]*'|[^\s"'\n]+)/gi,
    (_m, name, sep) => `${name}${sep}${REDACTED}`],
  ['bearer', /\bBearer\s+[A-Za-z0-9._~+/=-]+/g, () => `Bearer ${REDACTED}`],
  ['key-prefix', /(?:\bsk-ant-|\bsk-|\bghp_|\bgho_|\bgithub_pat_|\bxox[a-z]?-|\bAKIA)[A-Za-z0-9_-]{8,}/g, () => REDACTED],
  // 32+ base64/hex characters with at least one digit (plain path-like runs are kept).
  ['long-token', /[A-Za-z0-9+/=_-]{32,}/g, (m) => (/\d/.test(m) ? REDACTED : m)],
];

/** Redacts every known secret shape. Returns the new text and the number of replacements. */
export function redact(text) {
  let out = String(text ?? '');
  let count = 0;
  for (const [, re, fn] of REDACT_PATTERNS) {
    out = out.replace(re, (...args) => {
      const replaced = fn(...args);
      if (replaced !== args[0]) count++;
      return replaced;
    });
  }
  return { text: out, count };
}

export const TRUNCATED = '[truncated]';

/** Redact, then cut to `max` characters (the mark is included in the limit). */
export function clip(text, max, counter) {
  const r = redact(text);
  if (counter) counter.redactions += r.count;
  let t = r.text;
  if (t.length > max) t = `${t.slice(0, Math.max(0, max - TRUNCATED.length - 1))} ${TRUNCATED}`;
  return t;
}

/** One-line excerpt of at most `max` characters (AC-44). */
export function excerpt(text, max = 200, counter) {
  return clip(String(text ?? '').replace(/\s+/g, ' ').trim(), max, counter);
}

// Tool calls whose input names one of these are recorded, but their output never reaches the digest.
export const SENSITIVE_INPUT = /(?:^|[^A-Za-z0-9_])\.env(?:\b|$)|secrets\.json|credentials\.json|\.netrc|\.ssh\/|\.aws\/|\.gnupg\/|id_(?:rsa|ed25519|ecdsa)\b/;

export function isSensitiveCall(input) {
  let s;
  try { s = typeof input === 'string' ? input : JSON.stringify(input ?? {}); } catch { return true; }
  return SENSITIVE_INPUT.test(s);
}
