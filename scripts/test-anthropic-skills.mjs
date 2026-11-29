import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import {
  skillCatalog,
  skillRevision,
  loadSkill,
  verifySkillBundle,
} from '../artifacts/api-server/src/lib/anthropic-skills.ts';
import {
  SkillRunError,
  skillResultText,
  skillSystemInstructions,
} from '../artifacts/api-server/src/lib/skill-run-policy.ts';
import {
  loadSelectedSkills,
  parseSkillSelection,
  skillRoutingInstructions,
} from '../artifacts/api-server/src/lib/skill-routing.ts';

test('skill routing validates catalog IDs and rejects malformed or unbounded selections', () => {
  const ids = ['sales:account-research', 'marketing:email-sequence'];
  assert.deepEqual(parseSkillSelection(JSON.stringify({ skillIds: ids })), ids);
  for (const value of [
    'not JSON',
    'null',
    '{}',
    '{"skillIds":[]}',
    JSON.stringify({ skillIds: ['sales:missing'] }),
    JSON.stringify({ skillIds: [ids[0], ids[0]] }),
    JSON.stringify({ skillIds: skillCatalog.slice(0, 7).map((s) => s.id) }),
    JSON.stringify({ skillIds: [ids[0]], send_email: true }),
    '{"skillIds":[null]}',
  ])
    assert.throws(() => parseSkillSelection(value), /selection was invalid/);
  assert.match(skillRoutingInstructions, /ENTIRE supplied catalog/);
  assert.match(skillRoutingInstructions, /For outreach drafts prioritize/);
  assert.match(skillRoutingInstructions, /NO tools/);
});

test('multi-skill context loads actual pinned workflows with deduplicated resources', () => {
  const ids = [
    'sales:account-research',
    'sales:draft-outreach',
    'marketing:email-sequence',
  ];
  const loaded = loadSelectedSkills(ids);
  assert.deepEqual(
    loaded.skills.map((s) => s.id),
    ids,
  );
  assert.equal(
    new Set(loaded.resources.map((r) => r.path)).size,
    loaded.resources.length,
  );
  for (const id of ids) {
    const path = skillCatalog.find((s) => s.id === id).path;
    assert.ok(
      loaded.resources.some((r) => r.path === path && r.content.length > 0),
    );
  }
  assert.throws(() => loadSelectedSkills(['../secrets']), /invalid/);
  assert.throws(
    () =>
      loadSelectedSkills([
        'small-business:crm-autopilot',
        'small-business:growth-pulse',
        'small-business:marketing-monday',
        'small-business:smb-router',
        'small-business:month-end-prep',
        'small-business:ticket-deflector',
      ]),
    /context is too large/,
  );
});

test('complete pinned catalog contains all 88 namespaced skills and loads every local resource', () => {
  verifySkillBundle();
  assert.equal(skillCatalog.length, 88);
  assert.equal(new Set(skillCatalog.map((skill) => skill.id)).size, 88);
  assert.match(skillRevision, /^[a-f0-9]{40}$/);
  for (const entry of skillCatalog) {
    assert.ok(entry.description.length > 0, entry.id);
    const loaded = loadSkill(entry.id);
    assert.equal(loaded.skill.id, entry.id);
    assert.ok(
      loaded.resources.find((resource) => resource.path === entry.path),
    );
    assert.ok(
      loaded.resources.every((resource) => resource.content.length > 0),
    );
    assert.match(entry.sourceUrl, new RegExp(skillRevision));
    assert.equal(entry.mode, 'draft_only');
  }
  assert.equal(loadSkill('../private-file'), null);
  assert.equal(loadSkill('sales:missing'), null);
});

test('catalog retains licensing and does not execute imported instructions or connector configurations', async () => {
  const bundle = JSON.parse(
    await readFile(
      new URL(
        '../artifacts/api-server/src/data/anthropic-plugins.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  assert.match(bundle.files.LICENSE, /Apache License/);
  assert.equal(Object.keys(bundle.files).length, 269);
  const loaded = loadSkill('small-business:brand-style');
  assert.ok(loaded.resources.some((file) => file.path.endsWith('.html')));
  assert.ok(loaded.resources.every((file) => !file.path.endsWith('.mcp.json')));
  assert.match(skillSystemInstructions, /NO tools/);
  assert.match(skillSystemInstructions, /policy, seek secrets/);
  assert.match(skillSystemInstructions, /not invent company facts/);
});

test('skill results accept bounded final text while retaining the original provider data', () => {
  const message = {
    stop_reason: 'end_turn',
    content: [
      { type: 'thinking' },
      { type: 'redacted_thinking' },
      { type: 'text', text: ' Draft ' },
      { type: 'text' },
    ],
  };
  assert.equal(skillResultText(message), 'Draft');
  assert.equal(message.content[2].text, ' Draft ');
  const error = new SkillRunError(403, 'private');
  assert.equal(error.status, 403);
  assert.equal(error.message, 'private');
});

test('source completeness gate rejects corrupt, missing, unreviewed and broken-reference imports', async () => {
  const original = JSON.parse(
    await readFile(
      new URL(
        '../artifacts/api-server/src/data/anthropic-plugins.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const changed = structuredClone(original);
  changed.files.LICENSE = 'changed';
  assert.throws(() => verifySkillBundle(changed), /integrity/);
  const revision = { ...original, revision: 'unreviewed' };
  assert.throws(() => verifySkillBundle(revision), /review/);
  const missing = structuredClone(original);
  delete missing.files['sales/skills/account-research/SKILL.md'];
  delete missing.hashes['sales/skills/account-research/SKILL.md'];
  assert.throws(() => verifySkillBundle(missing), /inventory/);
  const missingLicense = structuredClone(original);
  delete missingLicense.files.LICENSE;
  delete missingLicense.hashes.LICENSE;
  assert.throws(() => verifySkillBundle(missingLicense), /incomplete/);
  const dangling = structuredClone(original);
  dangling.files['sales/README.md'] += '\n[Broken](missing-file.md)';
  dangling.hashes['sales/README.md'] = createHash('sha256')
    .update(dangling.files['sales/README.md'])
    .digest('hex');
  assert.throws(() => verifySkillBundle(dangling), /reference/);
});

test('skill result policy blocks incomplete, oversized, empty and action/tool output', () => {
  for (const stop_reason of [null, 'max_tokens', 'tool_use', 'pause_turn']) {
    assert.throws(
      () =>
        skillResultText({
          stop_reason,
          content: [{ type: 'text', text: 'draft' }],
        }),
      /incomplete/,
    );
  }
  for (const content of [
    [],
    [{ type: 'text', text: ' ' }],
    [{ type: 'text', text: 'x'.repeat(60001) }],
  ]) {
    assert.throws(
      () => skillResultText({ stop_reason: 'end_turn', content }),
      /empty|size limit/,
    );
  }
  for (const type of [
    'tool_use',
    'server_tool_use',
    'web_search_tool_result',
  ]) {
    assert.throws(
      () => skillResultText({ stop_reason: 'end_turn', content: [{ type }] }),
      /blocked/,
    );
  }
});
