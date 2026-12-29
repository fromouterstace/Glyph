import { monitor, root } from './lib/change-monitor.mjs';
import { fileChanges, fileSnapshot } from './lib/file-changes.mjs';

await monitor({
  name: 'file-monitor',
  variable: 'DISCORD_GLYPH_ALERTS_WEBHOOK',
  title: 'File changes',
  label: 'Glyph File Monitor',
  channel: 'alerts',
  read: () => fileSnapshot(root),
  diff: fileChanges,
});
