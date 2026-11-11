import test from 'node:test';
import assert from 'node:assert/strict';
import {
  replyEnvelope,
  replySubject,
} from '../artifacts/api-server/src/lib/web-reply-headers.ts';
import { mimeMessage } from '../artifacts/api-server/src/lib/mime-message.ts';

const headers = (overrides = {}) =>
  Object.entries({
    'Message-ID': '<root@mail.invalid>',
    From: 'Author <author@example.invalid>',
    To: 'Owner <owner@example.invalid>, Other <other@example.invalid>',
    Cc: 'Copy <copy@example.invalid>',
    Bcc: 'Secret <secret@example.invalid>',
    ...overrides,
  }).map(([name, value]) => ({ name, value }));

test('Reply targets the author; Reply all excludes self, duplicates and Bcc', () => {
  const one = replyEnvelope(headers(), 'OWNER@example.invalid', false);
  assert.deepEqual(one.toEmails, ['author@example.invalid']);
  assert.deepEqual(one.ccEmails, []);
  const all = replyEnvelope(headers(), 'owner@example.invalid', true);
  assert.deepEqual(all.toEmails, ['author@example.invalid']);
  assert.deepEqual(all.ccEmails, [
    'other@example.invalid',
    'copy@example.invalid',
  ]);
  assert.deepEqual(all.bccEmails, []);
  assert.deepEqual(all.referenceIds, ['root@mail.invalid']);
});

test('Reply-To is honored; sent follow-ups target original To and retain Cc only for all', () => {
  const received = replyEnvelope(
    headers({ 'Reply-To': 'reply@example.invalid' }),
    'owner@example.invalid',
    false,
  );
  assert.deepEqual(received.toEmails, ['reply@example.invalid']);
  const sent = headers({
    From: 'owner@example.invalid',
    To: 'first@example.invalid, second@example.invalid',
  });
  assert.deepEqual(
    replyEnvelope(sent, 'owner@example.invalid', false).toEmails,
    ['first@example.invalid'],
  );
  const all = replyEnvelope(sent, 'owner@example.invalid', true);
  assert.deepEqual(all.toEmails, [
    'first@example.invalid',
    'second@example.invalid',
  ]);
  assert.deepEqual(all.ccEmails, ['copy@example.invalid']);
});

test('blind-copy-only sent messages never silently expose their Bcc recipients', () => {
  assert.throws(
    () =>
      replyEnvelope(
        headers({
          From: 'owner@example.invalid',
          To: 'undisclosed-recipients:;',
          Cc: '',
        }),
        'owner@example.invalid',
        true,
      ),
    /No safe reply recipient/,
  );
  assert.throws(
    () => replyEnvelope(headers({ From: '' }), 'owner@example.invalid', false),
    /verified sender/,
  );
  assert.throws(
    () =>
      replyEnvelope(
        headers({ 'Message-ID': '' }),
        'owner@example.invalid',
        false,
      ),
    /message ID/,
  );
});

test('reply subjects and reference chains retain original identity without subject-only grouping', () => {
  assert.equal(replySubject('Hello'), 'Re: Hello');
  assert.equal(replySubject('Re: Hello'), 'Re: Hello');
  assert.throws(() => replySubject('x'.repeat(200)), /too long/);
  const chain = replyEnvelope(
    headers({ References: '<older@mail.invalid>' }),
    'owner@example.invalid',
    false,
  );
  assert.deepEqual(chain.referenceIds, [
    'older@mail.invalid',
    'root@mail.invalid',
  ]);
});

const mime = {
  from: 'owner@example.invalid',
  to: 'author@example.invalid',
  subject: 'Re: Hello',
  body: 'Reply',
  html: '<b>Reply</b>',
  rfcMessageId: 'new@glyph.mail',
  inReplyTo: 'root@mail.invalid',
  references: ['older@mail.invalid', 'root@mail.invalid'],
};
test('actual MIME carries standard folded references and rejects header injection', () => {
  const raw = Buffer.from(mimeMessage(mime), 'base64url').toString();
  assert.match(raw, /In-Reply-To: <root@mail.invalid>\r\n/);
  assert.match(
    raw,
    /References: <older@mail.invalid>\r\n <root@mail.invalid>\r\n/,
  );
  for (const id of [
    'root@mail.invalid\r\nBcc: hidden@example.invalid',
    '<root@mail.invalid>',
    'bad',
  ])
    assert.throws(
      () => mimeMessage({ ...mime, inReplyTo: id }),
      /Unsafe reply header/,
    );
  assert.throws(
    () => mimeMessage({ ...mime, references: Array(101).fill('x@y.invalid') }),
    /Unsafe reply header/,
  );
  assert.throws(
    () =>
      mimeMessage({ ...mime, references: [`${'x'.repeat(901)}@a.invalid`] }),
    /Unsafe reply header/,
  );
});

test('outgoing Cc fallback deduplicates visible recipients and never reintroduces self', () => {
  const all = replyEnvelope(
    headers({
      From: 'owner@example.invalid',
      To: 'OWNER@example.invalid',
      Cc: 'copy@example.invalid, COPY@example.invalid, owner@example.invalid',
    }),
    'OWNER@example.invalid',
    true,
  );
  assert.deepEqual(all.toEmails, ['copy@example.invalid']);
  assert.deepEqual(all.ccEmails, []);
  const received = replyEnvelope(
    headers({
      'Reply-To': 'invalid-address',
      To: 'AUTHOR@example.invalid, other@example.invalid',
      Cc: 'Other@example.invalid, owner@example.invalid',
    }),
    'owner@example.invalid',
    true,
  );
  assert.deepEqual(received.toEmails, ['author@example.invalid']);
  assert.deepEqual(received.ccEmails, ['other@example.invalid']);
});

test('self-directed or ambiguous From headers fail rather than guessing a recipient', () => {
  for (const from of [
    'owner@example.invalid',
    'one@example.invalid, two@example.invalid',
  ])
    assert.throws(
      () =>
        replyEnvelope(
          headers({
            From: from,
            To: 'owner@example.invalid',
            Cc: '',
          }),
          'owner@example.invalid',
          true,
        ),
      /safe reply recipient|verified sender/,
    );
});

test('reply recipient cap accepts 100 visible addresses and refuses 101', () => {
  const cc = Array.from({ length: 98 }, (_, i) => `copy${i}@example.invalid`);
  const all = replyEnvelope(
    headers({ Cc: cc.join(',') }),
    'owner@example.invalid',
    true,
  );
  // The fixture's other To recipient counts toward the same cap.
  assert.equal(all.toEmails.length + all.ccEmails.length, 100);
  assert.throws(
    () =>
      replyEnvelope(
        headers({
          Cc: [...cc, 'overflow@example.invalid'].join(','),
        }),
        'owner@example.invalid',
        true,
      ),
    /No safe reply recipient/,
  );
  assert.equal(
    replyEnvelope(
      headers({
        Cc: [...cc, 'overflow@example.invalid'].join(','),
      }),
      'owner@example.invalid',
      false,
    ).toEmails.length,
    1,
  );
});

test('long ancestry keeps the immediate parent last and the most recent 100 references', () => {
  const ancestors = Array.from(
    { length: 105 },
    (_, i) => `old${i}@mail.invalid`,
  );
  const result = replyEnvelope(
    headers({
      References: ancestors.map((id) => `<${id}>`).join(' '),
    }),
    'owner@example.invalid',
    false,
  );
  assert.equal(result.referenceIds.length, 100);
  assert.equal(result.referenceIds[0], 'old6@mail.invalid');
  assert.equal(result.referenceIds.at(-1), 'root@mail.invalid');
  assert.equal(replySubject('x'.repeat(196)).length, 200);
  assert.equal(replySubject('rE: ' + 'x'.repeat(196)).length, 200);
});
