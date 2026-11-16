import path from 'node:path';

/** Preview serves browser sources, not the surrounding workspace or uploads. */
export function previewFileSystem(artifactRoot: string) {
  const workspace = path.resolve(artifactRoot, '../..');
  return {
    strict: true,
    allow: [
      path.join(artifactRoot, 'index.html'),
      path.join(artifactRoot, 'src'),
      path.join(artifactRoot, 'public'),
      path.join(artifactRoot, 'node_modules'),
      path.join(workspace, 'node_modules'),
      path.join(workspace, 'lib/api-client-react/src'),
    ],
    deny: [
      '**/.env',
      '**/.env.*',
      '**/*.{crt,pem,key,p12,pfx}',
      '**/.git/**',
      '**/.agents/**',
      '**/.replit*',
      '**/docs/**',
      '**/attached_assets/**',
      '**/tests/**',
      '**/*.test.*',
    ],
  };
}
