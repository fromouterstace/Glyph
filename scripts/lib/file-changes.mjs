import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Tracked and new files; ignored output, dependencies and secrets stay out. */
export async function fileSnapshot(root, folders = []) {
  const names = execFileSync(
    'git',
    ['ls-files', '-co', '--exclude-standard', '-z', '--', ...folders],
    { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  )
    .split('\0')
    .filter(Boolean);
  const snapshot = {};
  for (const name of names) {
    try {
      const body = await readFile(path.join(root, name));
      const hash = createHash('sha256').update(body).digest('hex');
      snapshot[name] = `${hash}:${body.length}`;
    } catch (error) {
      // Deleted but still indexed, or a directory entry: not a present file.
      if (!['ENOENT', 'EISDIR'].includes(error.code)) throw error;
    }
  }
  return snapshot;
}

const size = (entry) => {
  const bytes = Number(entry.split(':')[1]);
  if (!Number.isFinite(bytes)) return '';
  return bytes < 1024 ? ` (${bytes} B)` : ` (${(bytes / 1024).toFixed(1)} KB)`;
};

export function fileChanges(before, after) {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names].sort().flatMap((name) => {
    if (!(name in before)) return [`[NEW] \`${name}\`${size(after[name])}`];
    if (!(name in after)) return [`[DEL] \`${name}\``];
    return before[name] === after[name]
      ? []
      : [`[MOD] \`${name}\`${size(after[name])}`];
  });
}

export async function loadState(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

export async function saveState(file, state) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(state));
}
