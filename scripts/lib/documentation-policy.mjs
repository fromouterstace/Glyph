import assert from 'node:assert/strict';
import { dirname, isAbsolute, relative, resolve } from 'node:path';

export const maintainedDocuments = [
  'README.md',
  'replit.md',
  'docs/index.md',
  'docs/glyph-canon.md',
  'docs/testing-canon.md',
  'docs/safety-status.md',
  'docs/authentication.md',
  'docs/guardrail-register.md',
  'docs/library.md',
  'docs/calendar-availability.md',
  'docs/database-integrity-contract.md',
  'docs/database-integrity-roadmap.md',
  'docs/security-activation.md',
  'docs/database-safety.md',
  'docs/database-deletion-protection.md',
  'docs/approvals/publish-constraint-repair/README.md',
  'docs/approvals/sequence-support-keys/README.md',
  'docs/sequences.md',
  'docs/slack-alerts.md',
  'docs/discord-alerts.md',
  'docs/salesforce-activity.md',
  'docs/salesforce-crm-sync.md',
  'docs/operations-runbook.md',
  'docs/companies.md',
  'docs/crm.md',
  'docs/shared-records.md',
  'docs/email-conversations.md',
  'docs/gmail-label-import.md',
  'docs/gmail-per-user-oauth.md',
  'docs/web-composer.md',
  'docs/html-security-header-delivery.md',
];
const builtins = new Set([
  'install',
  'add',
  'remove',
  'update',
  'exec',
  'dlx',
  'why',
  'audit',
  'list',
]);

function localTargets(root, path, source) {
  const text = source.replace(/```[\s\S]*?```/g, '');
  const targets = [];
  for (const match of text.matchAll(
    /!?\[[^\]\n]*\]\(\s*(<[^>]+>|[^\s)]+)(?:\s+["'][^)]*["'])?\s*\)/g,
  )) {
    const href = match[1].replace(/^<|>$/g, '');
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) continue;
    const target = decodeURIComponent(href.split(/[?#]/)[0]);
    if (!target) continue;
    const absolute = target.startsWith('/')
      ? resolve(root, `.${target}`)
      : resolve(root, dirname(path), target);
    const name = relative(root, absolute);
    assert.ok(
      !name.startsWith('..') && !isAbsolute(name),
      `${path}: documentation link escapes the workspace`,
    );
    targets.push(name);
  }
  return targets;
}

function rootCommands(source) {
  const examples = [
    ...[...source.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]),
    ...[...source.matchAll(/```(?:sh|bash|shell)\n([\s\S]*?)```/g)].map(
      (m) => m[1],
    ),
  ];
  return examples.flatMap((text) =>
    [...text.matchAll(/\bpnpm\s+(?:run\s+)?([a-z][\w:-]*)/g)]
      .map((m) => m[1])
      .filter((name) => !builtins.has(name)),
  );
}

export function assertDocumentationPolicy({
  root,
  files,
  scripts,
  exists,
  maintained = maintainedDocuments,
}) {
  let links = 0,
    commands = 0;
  for (const [path, source] of files) {
    for (const target of localTargets(root, path, source)) {
      assert.ok(exists(target), `${path}: missing local link target ${target}`);
      links++;
    }
    if (!maintained.includes(path)) continue;
    for (const name of rootCommands(source)) {
      assert.ok(
        Object.hasOwn(scripts, name),
        `${path}: unknown root command pnpm ${name}`,
      );
      commands++;
    }
  }
  const index = files.get('docs/index.md');
  assert.ok(index, 'Missing documentation index');
  const indexed = new Set(localTargets(root, 'docs/index.md', index));
  for (const path of maintained) {
    assert.ok(files.has(path), `Missing maintained document ${path}`);
    if (path !== 'docs/index.md')
      assert.ok(indexed.has(path), `Documentation index omits ${path}`);
  }
  assert.equal(
    scripts['check:docs'],
    'node scripts/check-documentation.mjs',
    'Documentation check command must retain the real checker',
  );
  assert.ok(
    scripts.check
      ?.split('&&')
      .map((s) => s.trim())
      .includes('pnpm check:docs'),
    'The mandatory quality gate omits documentation validation',
  );
  return { documents: files.size, links, commands };
}
