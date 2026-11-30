import test from 'node:test';
import assert from 'node:assert/strict';
import {
  outreachEmails,
  outreachGeneration,
  outreachHash,
  outreachStepsHash,
  outreachPreviewHash,
  matchesPreviewToken,
  SdrOutreachError,
} from '../artifacts/api-server/src/lib/sdr-outreach-policy.ts';

const emails = () =>
  [1, 48, 72].map((delayHours) => ({
    subject: 'A shared thread',
    body: 'Public company context.',
    delayHours,
  }));
test('requires exactly three grounded draft emails and no ready copy on insufficient evidence', () => {
  assert.equal(outreachEmails.parse(emails()).length, 3);
  const result = {
    status: 'draft',
    reason: 'Grounded in supplied facts.',
    emails: emails(),
    evidenceIds: ['e1'],
  };
  assert.equal(outreachGeneration.parse(result).status, 'draft');
  assert.throws(() =>
    outreachGeneration.parse({ ...result, emails: emails().slice(0, 2) }),
  );
  assert.throws(() => outreachGeneration.parse({ ...result, evidenceIds: [] }));
  assert.equal(
    outreachGeneration.parse({ ...result, status: 'insufficient', emails: [] })
      .emails.length,
    0,
  );
  assert.throws(() =>
    outreachGeneration.parse({
      ...result,
      status: 'insufficient',
      emails: emails().slice(0, 1),
    }),
  );
  assert.throws(() => outreachGeneration.parse({ ...result, approved: true }));
});
test('binds every subject, body, HTML and delay in a stable recipient-copy hash', () => {
  const original = emails();
  assert.equal(outreachStepsHash(original), outreachStepsHash(emails()));
  assert.notEqual(
    outreachStepsHash(original),
    outreachHash('different representation'),
  );
  for (const property of ['subject', 'body', 'delayHours', 'bodyHtml']) {
    const changed = emails();
    changed[1][property] =
      property === 'delayHours' ? 49 : 'Different exact content';
    assert.notEqual(outreachStepsHash(original), outreachStepsHash(changed));
  }
  assert.equal(
    outreachStepsHash([{ ...original[0], bodyHtml: null }]),
    outreachStepsHash([original[0]]),
  );
});
test('signs preview issuance with a server secret and rejects malformed or mismatched tokens', () => {
  const previous = process.env.SESSION_SECRET;
  try {
    process.env.SESSION_SECRET = 'unit-test-signing-not-a-live-secret';
    const token = outreachPreviewHash({ owner: 'fixture', revision: 1 });
    assert.equal(matchesPreviewToken(token, token), true);
    assert.equal(matchesPreviewToken(token, 'f'.repeat(64)), false);
    assert.equal(matchesPreviewToken(token, 'z'.repeat(64)), false);
    assert.notEqual(
      token,
      outreachPreviewHash({ owner: 'fixture', revision: 2 }),
    );
    assert.notEqual(token, outreachHash({ owner: 'fixture', revision: 1 }));
    delete process.env.SESSION_SECRET;
    assert.throws(
      () => outreachPreviewHash({}),
      (error) => error instanceof SdrOutreachError && error.status === 503,
    );
  } finally {
    if (previous === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previous;
  }
});
