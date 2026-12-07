import assert from 'node:assert/strict';
import { runSmoke } from './smoke-checks.mjs';
import { assertDocumentSecurity } from './document-security.mjs';

export async function runHttpContracts({ base, command }) {
  await command(['test:tracking-http'], { GLYPH_HTTP_BASE_URL: base });
}

/** Production-document checks must target the fresh harness, not Vite Preview. */
export async function runRuntimeProbes({
  base,
  command,
  smoke = runSmoke,
  fetchImpl = fetch,
}) {
  await runHttpContracts({ base, command });
  await smoke({ base, requireContactChunks: true, requireWebHealth: true });
  const path = '/companies/smoke-company.example';
  const response = await fetchImpl(`${base}${path}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(5_000),
  });
  assert.equal(response.status, 200, `${path}: unexpected document status`);
  assert.equal(
    response.headers.get('location'),
    null,
    `${path}: document redirect`,
  );
  assert.match(
    response.headers.get('content-type') ?? '',
    /^text\/html(?:;|$)/i,
    `${path}: expected HTML document`,
  );
  assertDocumentSecurity(response.headers, path);
  await response.arrayBuffer();
}
