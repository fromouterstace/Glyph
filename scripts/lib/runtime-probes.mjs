import { runSmoke } from './smoke-checks.mjs';
import { assertDocumentSecurity } from './document-security.mjs';

/** Production-document checks must target the fresh harness, not Vite Preview. */
export async function runRuntimeProbes({
  base,
  command,
  smoke = runSmoke,
  fetchImpl = fetch,
}) {
  await command(['test:tracking-http'], { GLYPH_HTTP_BASE_URL: base });
  await smoke({ base, requireContactChunks: true, requireWebHealth: true });
  const path = '/companies/smoke-company.example';
  const response = await fetchImpl(`${base}${path}`);
  assertDocumentSecurity(response.headers, path);
  await response.arrayBuffer();
}
