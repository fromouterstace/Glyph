import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import bundle from '../data/anthropic-plugins.json';

export const skillRevision = bundle.revision;
const files: Readonly<Record<string, string>> = bundle.files;
const plugins = ['sales', 'marketing', 'small-business'] as const;

function description(text: string) {
  const header = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const value =
    header.match(/(?:^|\n)description:\s*([^\n]*(?:\n[ \t]+[^\n]+)*)/)?.[1] ??
    '';
  return value
    .replace(/^[>|]['"]?\s*/, '')
    .replace(/\s+/g, ' ')
    .replace(/^["']|["']$/g, '')
    .trim()
    .slice(0, 1600);
}

export const skillCatalog = Object.entries(files)
  .filter(([path]) => /^[^/]+\/skills\/[^/]+\/SKILL\.md$/.test(path))
  .map(([path, content]) => {
    const [plugin, , name] = path.split('/');
    return {
      id: `${plugin}:${name}`,
      plugin,
      name: name.replaceAll('-', ' '),
      description: description(content),
      path,
      revision: skillRevision,
      mode: 'draft_only' as const,
      sourceUrl: `https://github.com/${bundle.repository}/blob/${skillRevision}/${path}`,
    };
  })
  .sort((a, b) => a.id.localeCompare(b.id));

export function verifySkillBundle(
  snapshot: {
    revision: string;
    files: Readonly<Record<string, string>>;
    hashes: Readonly<Record<string, string>>;
  } = bundle,
) {
  if (snapshot.revision !== '5e504ae11498f2b8daa30d86b7dab97b2ecd8092')
    throw new Error('Skill revision requires explicit review');
  for (const [path, content] of Object.entries(snapshot.files)) {
    const hash = createHash('sha256').update(content).digest('hex');
    if (hash !== snapshot.hashes[path])
      throw new Error('Skill resource integrity failed');
  }
  if (
    Object.keys(snapshot.files).length !==
      Object.keys(snapshot.hashes).length ||
    !snapshot.files.LICENSE
  )
    throw new Error('Skill source manifest is incomplete');
  const counts = plugins.map(
    (plugin) =>
      Object.keys(snapshot.files).filter(
        (path) =>
          path.startsWith(`${plugin}/skills/`) && path.endsWith('/SKILL.md'),
      ).length,
  );
  if (counts.join(',') !== '36,8,44')
    throw new Error('Skill inventory changed without review');
  for (const [path, content] of Object.entries(snapshot.files)) {
    for (const match of content.matchAll(/\]\(([^)\s]+\.md)(?:#[^)]*)?\)/g)) {
      if (match[1].includes('://')) continue;
      const resolved = posix.normalize(
        posix.join(posix.dirname(path), match[1]),
      );
      if (!snapshot.files[resolved])
        throw new Error('Pinned skill reference is missing');
    }
  }
}
verifySkillBundle();

function relatedPaths(path: string) {
  const plugin = path.split('/')[0];
  const directory = posix.dirname(path);
  const related = new Set([path, `${plugin}/CONNECTORS.md`]);
  for (const file of Object.keys(files)) {
    if (file.startsWith(`${directory}/`)) related.add(file);
  }
  // Follow only pinned, local markdown references. Never read the filesystem or
  // fetch model-selected paths, URLs, scripts or connector configurations.
  for (const file of related) {
    const content = files[file] ?? '';
    const links = [...content.matchAll(/\]\(([^)\s]+\.md)(?:#[^)]*)?\)/g)];
    const inline = [...content.matchAll(/`([^`\n]+\.(?:md|html|json))`/g)];
    for (const match of [...links, ...inline]) {
      const resolved = posix.normalize(
        posix.join(posix.dirname(file), match[1]),
      );
      if (resolved.startsWith(`${plugin}/`) && files[resolved])
        related.add(resolved);
    }
  }
  return [...related].filter((file) => files[file]);
}

export function loadSkill(id: string) {
  const skill = skillCatalog.find((entry) => entry.id === id);
  if (!skill) return null;
  const resources = relatedPaths(skill.path).map((path) => ({
    path,
    content: files[path],
  }));
  const characters = resources.reduce(
    (size, entry) => size + entry.content.length,
    0,
  );
  if (characters > 180_000)
    throw new Error('Skill context exceeds its reviewed budget');
  return { skill, resources };
}

export const skillSafetyNotice =
  'Draft and analysis mode only. No live browsing, sending, posting, payments, bookings or CRM updates. ' +
  'Use supplied context or existing public company findings. Missing tools stay unavailable. ' +
  'Review all results; financial, tax, legal and HR outputs are not professional advice. ' +
  'Supplied context and optional saved company findings are sent to Claude through Replit AI Integrations; usage is billed to Replit credits. ' +
  'Runs are private to your signed-in account.';
