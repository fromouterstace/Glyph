import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

test('MCP source guard rejects direct record or file deletion patterns', () => {
  const source = (path) =>
    readFileSync(
      new URL(`../artifacts/api-server/src/${path}`, import.meta.url),
      'utf8',
    );
  for (const path of [
    'lib/mcp-oauth.ts',
    'lib/mcp-tools.ts',
    'lib/mcp-activity-tools.ts',
    'routes/glyph-mcp.ts',
  ]) {
    const content = source(path);
    assert.doesNotMatch(content, /\b(?:db|tx)\s*\.\s*delete\s*\(/);
    assert.doesNotMatch(
      content,
      /\b(?:DELETE\s+FROM|TRUNCATE\s+TABLE|DROP\s+TABLE)\b/i,
    );
    assert.doesNotMatch(
      content,
      /\b(?:unlink|unlinkSync|rm|rmSync|rmdir|deleteObject|deleteFile)\s*\(/,
    );
  }
  assert.doesNotMatch(
    source('lib/mcp-tools.ts'),
    /\.\s*(?:insert|update|delete)\s*\(/,
  );
  assert.doesNotMatch(
    source('lib/mcp-activity-tools.ts'),
    /\.\s*(?:insert|update|delete)\s*\(/,
  );
});
