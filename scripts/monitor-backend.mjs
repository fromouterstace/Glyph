import { createRequire } from 'node:module';
import {
  databaseChanges,
  databaseSnapshot,
} from '../artifacts/api-server/src/lib/database-changes.ts';
import { monitor, root } from './lib/change-monitor.mjs';
import { fileChanges, fileSnapshot } from './lib/file-changes.mjs';

const require = createRequire(
  new URL('../lib/db/package.json', import.meta.url),
);
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
pool.on('error', () => console.error('backend-monitor: database reconnecting'));

await monitor({
  name: 'backend-monitor',
  variable: 'DISCORD_GLYPH_BACKEND_WEBHOOK',
  title: 'Backend and database changes',
  label: 'Glyph Backend Monitor',
  channel: 'backend',
  read: async () => ({
    files: await fileSnapshot(root, ['artifacts/api-server', 'lib']),
    database: await databaseSnapshot((text) => pool.query(text)),
  }),
  diff: (before, after) => [
    ...fileChanges(before.files, after.files),
    ...databaseChanges(before.database, after.database),
  ],
});
