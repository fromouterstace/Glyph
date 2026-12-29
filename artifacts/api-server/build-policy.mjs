export const apiExternalPackages = Object.freeze([
  '*.node',
  'pg-native',
  '@google-cloud/storage',
  // Large and used by one feature each: loaded from node_modules when needed.
  '@anthropic-ai/sdk',
  '@coroboros/location-timezone',
  '@coroboros/location-timezone/*',
]);

/** Bundled code that cannot run in this service, replaced at build time. */
export const apiModuleReplacements = Object.freeze([
  // Zod ships error messages in every language; Glyph only uses English.
  {
    filter: /[\\/]zod[\\/]v4[\\/]locales[\\/]index\.js$/,
    contents: 'export { default as en } from "./en.js";',
  },
  // Chinese, Japanese and Korean byte tables. The only users are the request
  // parsers, and the JSON and form parsers reject those charsets beforehand.
  // Adding express.text() or express.raw() decoding would need them again.
  {
    filter: /[\\/]iconv-lite[\\/]encodings[\\/]dbcs-data\.js$/,
    contents: 'module.exports = {};',
  },
  // Fallback for runtimes without web streams; Node 24 has them built in.
  {
    filter: /[\\/]web-streams-polyfill[\\/]dist[\\/]ponyfill[^\\/]*\.js$/,
    contents: 'module.exports = {};',
  },
]);

export function assertApiSourceMapPolicy(map, nodeEnv) {
  if (
    !Array.isArray(map.sources) ||
    map.sources.length === 0 ||
    typeof map.mappings !== 'string' ||
    map.mappings.length === 0
  )
    throw new Error('API source maps must include source mappings.');

  const hasSourcesContent = Array.isArray(map.sourcesContent);
  const embedsSourceText =
    hasSourcesContent &&
    map.sourcesContent.some((source) => typeof source === 'string');

  if (nodeEnv === 'production' && hasSourcesContent)
    throw new Error('Production API source maps must omit sourcesContent.');
  if (nodeEnv !== 'production' && !embedsSourceText)
    throw new Error('Development API source maps must retain source text.');

  return { sourceCount: map.sources.length, embedsSourceText };
}
