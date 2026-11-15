import test from 'node:test';
import assert from 'node:assert/strict';
import {
  configuredSystemAdminEmails,
  isSystemAdmin,
} from '../artifacts/api-server/src/lib/system-admin.ts';

const verified = (emailAddress) => ({
  emailAddress,
  verification: { status: 'verified' },
});

test('admin email configuration is trimmed, case-insensitive, and ignores blanks', () => {
  assert.deepEqual(
    [...configuredSystemAdminEmails(' Admin@Example.com, ,other@example.com ')],
    ['admin@example.com', 'other@example.com'],
  );
  assert.equal(configuredSystemAdminEmails(undefined).size, 0);
});

test('only a verified configured email grants system access', async () => {
  const getUser = async () => ({
    emailAddresses: [
      {
        emailAddress: 'admin@example.com',
        verification: { status: 'unverified' },
      },
      verified('ADMIN@example.com'),
    ],
  });
  assert.equal(
    await isSystemAdmin('user_1', ' Admin@example.com ', getUser),
    true,
  );
  assert.equal(
    await isSystemAdmin('user_1', 'other@example.com', getUser),
    false,
  );
  assert.equal(await isSystemAdmin(null, 'admin@example.com', getUser), false);
  assert.equal(await isSystemAdmin('user_1', undefined, getUser), false);
});

test('missing allowlist denies access without looking up a user', async () => {
  let lookedUp = false;
  const allowed = await isSystemAdmin('user_1', '', async () => {
    lookedUp = true;
    return { emailAddresses: [verified('admin@example.com')] };
  });
  assert.equal(allowed, false);
  assert.equal(lookedUp, false);
});

test('fixed existing-account cohort grants verified accounts but never later signups', async () => {
  const cutoff = '2026-11-15T22:14:25.526Z';
  const before = Date.parse(cutoff) - 1;
  for (const [createdAt, status, expected] of [
    [before, 'verified', true],
    [before + 1, 'verified', false],
    [before + 2, 'verified', false],
    [before, 'unverified', false],
    [undefined, 'verified', false],
    [NaN, 'verified', false],
    [0, 'verified', false],
  ]) {
    const result = await isSystemAdmin(
      'existing-user',
      '',
      async () => ({
        createdAt,
        emailAddresses: [
          { emailAddress: 'member@example.com', verification: { status } },
        ],
      }),
      cutoff,
    );
    assert.equal(result, expected, `createdAt=${createdAt}, status=${status}`);
  }
});

test('invalid cohort configuration fails closed and does not replace explicit grants', async () => {
  const getUser = async () => ({
    createdAt: 1,
    emailAddresses: [verified('admin@example.com')],
  });
  assert.equal(await isSystemAdmin('u', '', getUser, 'not-a-date'), false);
  assert.equal(
    await isSystemAdmin('u', 'admin@example.com', getUser, 'not-a-date'),
    true,
  );
  assert.equal(
    await isSystemAdmin(null, '', getUser, '2026-11-15T22:14:25.526Z'),
    false,
  );
});
