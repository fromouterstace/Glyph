import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarProviderFailure } from '../artifacts/api-server/src/lib/calendar-provider-error.ts';

const failure = (reason, status = 403) =>
  Response.json(
    {
      error: {
        message: 'untrusted raw account or token detail',
        errors: [{ reason }],
      },
    },
    { status },
  );

for (const reason of ['accessNotConfigured', 'SERVICE_DISABLED']) {
  test(`disabled Calendar API is an administrator action, not false reconnect advice: ${reason}`, async () => {
    const error = await calendarProviderFailure(failure(reason));
    assert.equal(error.status, 503);
    assert.equal(error.failureKind, 'api_disabled');
    assert.equal(error.providerStatus, 403);
    assert.equal(error.providerReason, reason);
    assert.match(
      error.message,
      /administrator must enable Google Calendar API/,
    );
    assert.doesNotMatch(error.message, /untrusted raw/);
  });
}
test('Google RPC ErrorInfo identifies a disabled service without a legacy errors array', async () => {
  const error = await calendarProviderFailure(
    Response.json(
      {
        error: {
          details: [
            {
              reason: 'SERVICE_DISABLED',
              metadata: { consumer: 'private project' },
            },
          ],
        },
      },
      { status: 403 },
    ),
  );
  assert.equal(error.failureKind, 'api_disabled');
  assert.doesNotMatch(JSON.stringify(error), /private project/);
});
test('scope rejection points to reconnect while quota rejection asks the user to wait', async () => {
  const scope = await calendarProviderFailure(
    failure('insufficientPermissions'),
  );
  assert.equal(scope.status, 409);
  assert.match(scope.message, /Reconnect Calendar/);
  const quota = await calendarProviderFailure(failure('rateLimitExceeded'));
  assert.equal(quota.status, 429);
  assert.equal(quota.failureKind, 'rate_limited');
});
test('unknown or non-JSON provider errors stay explicit and do not reflect raw bodies', async () => {
  for (const response of [
    failure('bad reason containing account info'),
    new Response('private provider body', { status: 503 }),
  ]) {
    const error = await calendarProviderFailure(response);
    assert.equal(error.status, 502);
    assert.equal(error.providerReason, 'unclassified');
    assert.doesNotMatch(error.message, /account info|private provider body/);
  }
});
test('unauthorized Calendar does not claim that the Gmail connection was removed', async () => {
  const error = await calendarProviderFailure(failure('authError', 401));
  assert.equal(error.status, 409);
  assert.match(error.message, /Gmail connection has not been removed/);
});
