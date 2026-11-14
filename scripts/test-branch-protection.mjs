import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateBranchProtection,
  inspectBranchProtection,
} from './lib/branch-protection.mjs';

const protectedBranch = {
  required_status_checks: {
    strict: true,
    checks: [{ context: 'quality', app_id: 1 }],
  },
  required_pull_request_reviews: {
    required_approving_review_count: 1,
    dismiss_stale_reviews: true,
    bypass_pull_request_allowances: { users: [], teams: [], apps: [] },
  },
  enforce_admins: { enabled: true },
  allow_force_pushes: { enabled: false },
  allow_deletions: { enabled: false },
  required_conversation_resolution: { enabled: true },
};

test('remote protection requires a review, current app-bound check and no admin bypass', () => {
  assert.equal(evaluateBranchProtection(protectedBranch, 1).verified, true);
  for (const key of Object.keys(protectedBranch))
    assert.equal(
      evaluateBranchProtection({ ...protectedBranch, [key]: null }, 1).verified,
      false,
    );
  for (const checks of [
    [],
    [{ context: 'quality' }],
    [{ context: 'wrong', app_id: 1 }],
  ])
    assert.equal(
      evaluateBranchProtection(
        {
          ...protectedBranch,
          required_status_checks: { strict: true, checks },
        },
        1,
      ).verified,
      false,
    );
  assert.equal(evaluateBranchProtection(null, 1).verified, false);
  for (const appId of [undefined, 0, -1, 2, '1'])
    assert.equal(
      evaluateBranchProtection(protectedBranch, appId).verified,
      false,
    );
});

test('review bypass users, teams and apps prevent verification', () => {
  for (const key of ['users', 'teams', 'apps'])
    assert.equal(
      evaluateBranchProtection(
        {
          ...protectedBranch,
          required_pull_request_reviews: {
            ...protectedBranch.required_pull_request_reviews,
            bypass_pull_request_allowances: { [key]: [{ id: 1 }] },
          },
        },
        1,
      ).verified,
      false,
    );
});

test('branch inspection pins the API origin and never follows credential redirects', async () => {
  const result = await inspectBranchProtection({
    repository: 'fixture/repo',
    branch: 'release/example',
    token: 'synthetic',
    fetchImpl: async (url, init) => {
      assert.ok(
        [
          'https://api.github.com/repos/fixture/repo/branches/release%2Fexample/protection',
          'https://api.github.com/apps/github-actions',
        ].includes(url),
      );
      assert.equal(init.redirect, 'error');
      assert.equal(init.headers.authorization, 'Bearer synthetic');
      return Response.json(
        url.endsWith('/apps/github-actions') ? { id: 1 } : protectedBranch,
      );
    },
  });
  assert.equal(result.verified, true);
});

test('missing access, invalid targets, unavailable APIs and ruleset-only replies fail closed', async () => {
  const valid = { repository: 'fixture/repo', token: 'synthetic' };
  for (const change of [
    { token: '' },
    { repository: 'https://attacker.invalid' },
    { branch: '' },
  ])
    await assert.rejects(
      inspectBranchProtection({ ...valid, ...change }),
      /required/,
    );
  for (const status of [401, 403, 404, 429, 500])
    await assert.rejects(
      inspectBranchProtection({
        ...valid,
        fetchImpl: async () => new Response('', { status }),
      }),
      /could not be verified/,
    );
  assert.equal(
    (
      await inspectBranchProtection({
        ...valid,
        fetchImpl: async () => Response.json({ rulesets: [] }),
      })
    ).verified,
    false,
  );
});

test('the CLI never treats missing credentials as verified enforcement', () => {
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('./check-branch-protection.mjs', import.meta.url)),
      'fixture/repo',
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_TOKEN: '' },
    },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /remote_branch_protection_unverified/);
  assert.doesNotMatch(result.stderr, /Bearer|synthetic/);
});

test('the real CLI accepts pnpm separators and propagates a failed remote policy', () => {
  const script = fileURLToPath(
    new URL('./check-branch-protection.mjs', import.meta.url),
  );
  for (const policy of [protectedBranch, {}]) {
    const preload = `globalThis.fetch = async (url) => {
      if (url === 'https://api.github.com/apps/github-actions')
        return Response.json({ id: 1 });
      if (url !== 'https://api.github.com/repos/fixture/repo/branches/main/protection')
        throw new Error('Unexpected target');
      return Response.json(${JSON.stringify(policy)});
    };`;
    const result = spawnSync(
      process.execPath,
      [
        `--import=data:text/javascript,${encodeURIComponent(preload)}`,
        script,
        '--',
        'fixture/repo',
        'main',
      ],
      { encoding: 'utf8', env: { ...process.env, GITHUB_TOKEN: 'synthetic' } },
    );
    assert.equal(
      result.status,
      policy === protectedBranch ? 0 : 1,
      result.stderr,
    );
    assert.equal(
      JSON.parse(result.stdout).verified,
      policy === protectedBranch,
    );
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic|Bearer/);
  }
});
