import test from 'node:test';
import assert from 'node:assert/strict';

test('storage selects explicit sidecar federation without a deprecated credentials constructor', async (t) => {
  const warnings = [];
  t.mock.method(console, 'warn', (...args) => warnings.push(args.join(' ')));
  const { objectStorageClient } =
    await import('../artifacts/api-server/src/lib/objectStorage.ts');
  const auth = objectStorageClient.authClient;
  assert.equal(auth.jsonContent, null);
  const credential = await auth.getClient();
  assert.equal(credential.constructor.name, 'IdentityPoolClient');
  assert.equal(credential.audience, 'replit');
  assert.equal(credential.subjectTokenType, 'access_token');
  assert.equal(credential.tokenUrl, 'http://127.0.0.1:1106/token');
  assert.equal(
    credential.subjectTokenSupplier.url,
    'http://127.0.0.1:1106/credential',
  );
  assert.equal(credential.subjectTokenSupplier.formatType, 'json');
  assert.equal(
    credential.subjectTokenSupplier.subjectTokenFieldName,
    'access_token',
  );
  assert.equal(credential.universeDomain, 'googleapis.com');
  assert.deepEqual(credential.scopes, [
    'https://www.googleapis.com/auth/devstorage.full_control',
  ]);
  assert.deepEqual(warnings, []);
});
