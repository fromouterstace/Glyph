export const apiExternalPackages = Object.freeze([
  '*.node',
  'pg-native',
  '@google-cloud/storage',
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
