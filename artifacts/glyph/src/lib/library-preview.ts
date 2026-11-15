export type LibraryPreviewKind = 'pdf' | 'image' | 'text' | 'unsupported';

const safeImageTypes = new Set([
  'image/avif',
  'image/bmp',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export function libraryPreviewKind(contentType: string): LibraryPreviewKind {
  const mediaType = contentType.split(';', 1)[0].trim().toLowerCase();
  if (mediaType === 'image/svg+xml') return 'unsupported';
  if (mediaType === 'application/pdf') return 'pdf';
  if (safeImageTypes.has(mediaType)) return 'image';
  if (
    mediaType.startsWith('text/') ||
    mediaType === 'application/json' ||
    mediaType === 'application/xml' ||
    mediaType.endsWith('+json') ||
    mediaType.endsWith('+xml')
  )
    return 'text';
  return 'unsupported';
}
