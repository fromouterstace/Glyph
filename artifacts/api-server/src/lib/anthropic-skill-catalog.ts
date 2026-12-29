import source from '../anthropic-skills/catalog';

export const ANTHROPIC_SKILL_SOURCE_COMMIT = source.sourceCommit;
const files = source.files;
const plugins = ['sales', 'marketing', 'small-business'] as const;
export type AnthropicSkillPlugin = (typeof plugins)[number];

export type AnthropicSkill = {
  id: string;
  plugin: AnthropicSkillPlugin;
  name: string;
  description: string;
  inputGuide: string;
  connectorMentions: string[];
  sourceFiles: string[];
  sourceCommit: string;
};

export class AnthropicSkillCatalogError extends Error {
  readonly status = 400;
}

const CONNECTOR_TERMS = [
  'CRM',
  'email',
  'calendar',
  'chat',
  'knowledge base',
  'conversation intelligence',
  'data enrichment',
  'sales engagement',
  'competitive intelligence',
  'project tracker',
  'accounting',
  'payments',
  'payroll',
  'tax',
  'advertising',
  'social media',
  'Canva',
  'Shopify',
  'QuickBooks',
  'Xero',
  'HubSpot',
  'Salesforce',
  'Gmail',
  'Google Drive',
  'Slack',
  'Notion',
];

function frontmatterField(markdown: string, key: string): string {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return '';
  const lines = match[1].split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^${key}:`).test(line));
  if (start < 0) return '';
  const value = lines[start].slice(key.length + 1).trim();
  if (value && value !== '|' && value !== '>')
    return value.replace(/^["']|["']$/g, '');
  const text: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line && !/^\s/.test(line)) break;
    text.push(line.trim());
  }
  return text.join(value === '>' ? ' ' : '\n').trim();
}

function section(markdown: string, name: string, maxLength: number): string {
  const heading = markdown.match(
    new RegExp(`^#{2,3} ${name}\\b[^\\r\\n]*\\r?\\n`, 'im'),
  );
  if (!heading || heading.index === undefined) return '';
  const content = markdown.slice(heading.index + heading[0].length);
  const nextHeading = /^#{2,3} /m.exec(content);
  return content
    .slice(0, nextHeading?.index ?? content.length)
    .trim()
    .slice(0, maxLength);
}

function pluginFor(path: string): AnthropicSkillPlugin {
  const plugin = path.split('/')[0];
  if (plugins.includes(plugin as AnthropicSkillPlugin))
    return plugin as AnthropicSkillPlugin;
  throw new AnthropicSkillCatalogError(
    'That skill is not in the pinned library.',
  );
}

function skillPaths(): string[] {
  return Object.keys(files)
    .filter((path) => path.endsWith('/SKILL.md'))
    .sort((a, b) => a.localeCompare(b));
}

function skillFromPath(path: string): AnthropicSkill {
  const markdown = files[path];
  if (!markdown)
    throw new AnthropicSkillCatalogError(
      'That skill is not in the pinned library.',
    );
  const plugin = pluginFor(path);
  const skillId = path.split('/')[2];
  const connectorMentions = CONNECTOR_TERMS.filter((term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(markdown);
  });
  return {
    id: `${plugin}/${skillId}`,
    plugin,
    name: frontmatterField(markdown, 'name') || skillId,
    description:
      frontmatterField(markdown, 'description') ||
      'This skill has no short description in its source.',
    inputGuide:
      section(markdown, 'Inputs', 6000) ||
      'The skill does not define a separate Inputs section. Provide the relevant details as text.',
    connectorMentions,
    sourceFiles: linkedSourcePaths(path, markdown),
    sourceCommit: ANTHROPIC_SKILL_SOURCE_COMMIT,
  };
}

export function listAnthropicSkills(): AnthropicSkill[] {
  return skillPaths().map(skillFromPath);
}

export function getAnthropicSkill(
  plugin: string,
  skillId: string,
): AnthropicSkill {
  if (!plugins.includes(plugin as AnthropicSkillPlugin))
    throw new AnthropicSkillCatalogError(
      'Choose a supported skill collection.',
    );
  return skillFromPath(`${plugin}/skills/${skillId}/SKILL.md`);
}

function linkedSourcePaths(skillPath: string, markdown: string): string[] {
  const plugin = pluginFor(skillPath);
  const found = new Set<string>([skillPath]);
  for (const match of markdown.matchAll(/!?\[[^\]]*]\(([^)]+)\)/g)) {
    const target = match[1].trim().split('#', 1)[0].split('?', 1)[0];
    if (!target || /^(?:https?:|mailto:|#)/i.test(target)) continue;
    let decoded: string;
    try {
      decoded = decodeURIComponent(target);
    } catch {
      continue;
    }
    const path = normalizeSourcePath(skillPath, decoded);
    if (
      path.startsWith(`${plugin}/`) &&
      /\.(?:md|html)$/i.test(path) &&
      files[path] &&
      !/(?:^|\/)(?:confidential|case[-_]stud(?:y|ies))(?:\/|[-_.])/i.test(path)
    )
      found.add(path);
  }
  return [...found];
}

function normalizeSourcePath(from: string, target: string): string {
  const segments = [...from.split('/').slice(0, -1), ...target.split('/')];
  const result: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') result.pop();
    else result.push(segment);
  }
  return result.join('/');
}

export function loadAnthropicSkillInstructions(skill: AnthropicSkill) {
  const skillPath = `${skill.plugin}/skills/${skill.id.split('/')[1]}/SKILL.md`;
  const primary = files[skillPath];
  if (!primary)
    throw new AnthropicSkillCatalogError(
      'That skill is not in the pinned library.',
    );
  const sourceFiles = linkedSourcePaths(skillPath, primary);
  const sourceText = sourceFiles
    .map((path) => `\n\n--- Source file: ${path} ---\n${files[path]}`)
    .join('');
  if (sourceText.length > 80_000)
    throw new AnthropicSkillCatalogError(
      'This skill and its linked references exceed the safe context limit.',
    );
  return {
    sourceText,
    sourceFiles,
    sourceCommit: ANTHROPIC_SKILL_SOURCE_COMMIT,
  };
}
