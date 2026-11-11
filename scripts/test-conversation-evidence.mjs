import assert from 'node:assert/strict';
import test from 'node:test';
import { conversationEvidence } from '../artifacts/api-server/src/lib/conversation-evidence.ts';

const header = (name, value) => ({ name, value });
test('conversation evidence uses standard headers, not subjects or Gmail threads', () => {
  assert.deepEqual(
    conversationEvidence([
      header('Message-ID', '<reply@mail.invalid>'),
      header('References', '<root@mail.invalid> <parent@mail.invalid>'),
      header('in-reply-to', '<parent@mail.invalid>'),
      header('From', 'Sender <sender@example.invalid>'),
      header('Subject', 'Re: coincidental subject'),
    ]),
    {
      rfcMessageId: 'reply@mail.invalid',
      referenceIds: ['root@mail.invalid', 'parent@mail.invalid'],
      senderEmail: 'sender@example.invalid',
    },
  );
  assert.deepEqual(
    conversationEvidence([header('Subject', 'Re: same')]).referenceIds,
    [],
  );
});
test('self references, duplicate ids, and ambiguous identities are rejected', () => {
  const result = conversationEvidence([
    header('Message-ID', '<reply@mail.invalid>'),
    header(
      'References',
      '<reply@mail.invalid> <Case@mail.invalid> <case@mail.invalid>',
    ),
    header('From', 'a@example.invalid, b@example.invalid'),
  ]);
  assert.deepEqual(result.referenceIds, [
    'Case@mail.invalid',
    'case@mail.invalid',
  ]);
  assert.equal(result.senderEmail, '');
  assert.equal(
    conversationEvidence([
      header('Message-ID', '<a@mail.invalid> <b@mail.invalid>'),
    ]).rfcMessageId,
    null,
  );
});
test('conversation evidence limits retained headers without merging malformed ids', () => {
  const result = conversationEvidence([
    header('Message-ID', '<reply@mail.invalid>'),
    header(
      'References',
      Array.from({ length: 150 }, (_, i) => `<${i}@mail.invalid>`).join(' '),
    ),
  ]);
  assert.equal(result.referenceIds.length, 100);
  assert.equal(result.referenceIds[0], '50@mail.invalid');
  assert.deepEqual(
    conversationEvidence([header('References', 'not an id')]).referenceIds,
    [],
  );
});
