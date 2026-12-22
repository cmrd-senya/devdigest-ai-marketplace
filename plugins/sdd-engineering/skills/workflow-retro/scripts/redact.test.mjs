import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { REDACTED, clip, excerpt, isSensitiveCall, redact } from './lib/redact.mjs';

// Secret-shaped strings are assembled here, never written as literals (D26).
const j = (...p) => p.join('');
const SAMPLES = {
  'sk-ant': j('sk', '-ant-', 'ap', 'i03', '-abcdEFGH1234'),
  'sk-': j('sk', '-', 'proj', 'ABCDEFGH12345678'),
  ghp: j('gh', 'p_', 'a1'.repeat(18)),
  gho: j('gh', 'o_', 'b2'.repeat(18)),
  github_pat: j('github', '_pat_', '11ABCDEFG', '0'.repeat(20)),
  xox: j('xo', 'xb-', '1234567890-abcdefgh'),
  akia: j('AK', 'IA', 'ABCDEFGHIJ123456'),
};

describe('redact', () => {
  for (const [name, secret] of Object.entries(SAMPLES)) {
    test(`key prefix ${name}`, () => {
      const r = redact(`value: ${secret} end`);
      assert.ok(!r.text.includes(secret), r.text);
      assert.ok(r.text.includes(REDACTED));
      assert.ok(r.count >= 1);
    });
  }

  test('Bearer token, PEM block, NAME=value', () => {
    const bearer = redact(`Authorization: Bearer ${j('abc', '.def', '.ghi')}`).text;
    assert.equal(bearer, `Authorization: Bearer ${REDACTED}`);
    const pem = j('-----BEGIN ', 'RSA PRIVATE KEY-----\nMIIB\n-----END ', 'RSA PRIVATE KEY-----');
    assert.equal(redact(`a\n${pem}\nb`).text, `a\n${REDACTED}\nb`);
    assert.equal(redact(j('DB_PASS', 'WORD=hunter2')).text, `DB_PASSWORD=${REDACTED}`);
    assert.equal(redact(j('export API_', 'KEY="abc def"')).text, `export API_KEY=${REDACTED}`);
    assert.equal(redact(j('my_secret', '=x')).text, `my_secret=${REDACTED}`);
  });

  test('long base64/hex runs with a digit are redacted, path-like runs without digits are kept', () => {
    const tok = j('a9f3', 'c'.repeat(20), '0123456789');
    assert.equal(redact(`id ${tok}`).text, `id ${REDACTED}`);
    const path = 'src/modules/orders/infrastructure/repository';
    assert.equal(redact(path).text, path);
    const words = 'This is an ordinary sentence about agents and tokens.';
    assert.equal(redact(words).text, words);
  });

  test('excerpts are capped at 200 characters and marked', () => {
    const e = excerpt('x '.repeat(500));
    assert.ok(e.length <= 200);
    assert.ok(e.endsWith('[truncated]'));
    assert.equal(excerpt('short'), 'short');
    assert.ok(clip('y'.repeat(5000), 4000).length <= 4000);
  });

  test('clip counts redactions', () => {
    const counter = { redactions: 0 };
    clip(`one ${SAMPLES.ghp} two ${SAMPLES.akia}`, 1000, counter);
    assert.equal(counter.redactions, 2);
  });
});

describe('sensitive calls', () => {
  test('flags .env, secrets.json and credential paths', () => {
    assert.ok(isSensitiveCall({ command: 'cat .env' }));
    assert.ok(isSensitiveCall({ file_path: '/p/.env.local' }));
    assert.ok(isSensitiveCall({ file_path: '/home/u/app/secrets.json' }));
    assert.ok(isSensitiveCall({ command: 'cat ~/.aws/credentials' }));
    assert.ok(isSensitiveCall({ file_path: '/home/u/.ssh/id_rsa' }));
    assert.ok(!isSensitiveCall({ file_path: '/p/src/environment.ts' }));
    assert.ok(!isSensitiveCall({ command: 'node -e "process.env.HOME"' }));
  });
});
