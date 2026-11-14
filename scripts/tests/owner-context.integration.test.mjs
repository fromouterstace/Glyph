import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  defaultProvider,
} from './helpers/service-harness.mjs';
import { fixtureId, messageFixture } from '../lib/database-fixture.mjs';
import { messageSignalSummaries } from '../../artifacts/api-server/src/lib/message-signal-queries.ts';
import { messageLinkClickCounts } from '../../artifacts/api-server/src/lib/glyph-queries.ts';

let h, first, second, mine, theirs, archived;
beforeAll(async () => {
  h = await serviceHarness();
  first = h.identity();
  second = h.identity();
  mine = await messageFixture(h.sql, { ownerId: first });
  theirs = await messageFixture(h.sql, { ownerId: second });
  archived = await messageFixture(h.sql, { ownerId: first });
  await h.sql('UPDATE glyph_messages SET archived_at=now() WHERE id=$1', [
    archived.id,
  ]);
  for (const message of [mine, theirs, archived]) {
    await h.sql(
      `INSERT INTO glyph_events
      (id,message_id,type,url,source,read,fingerprint) VALUES($1,$2,'click','https://example.org','Fixture',false,$1)`,
      [fixtureId(), message.id],
    );
  }
  // The trigger is a fixture-only observation of the real application's writes,
  // not a substitute for the separate restricted-role/FORCE RLS tests.
  await h.sql(`CREATE FUNCTION fixture_bound_write() RETURNS trigger
    LANGUAGE plpgsql AS $$ DECLARE expected text; BEGIN
      IF TG_TABLE_NAME IN ('glyph_messages','glyph_settings','glyph_contacts','glyph_label_imports') THEN
        expected := NEW.owner_id;
      ELSE
        SELECT owner_id INTO expected FROM glyph_messages WHERE id=NEW.message_id;
      END IF;
      IF expected IS NULL OR expected IS DISTINCT FROM nullif(current_setting('glyph.owner_id',true),'') THEN
        RAISE EXCEPTION 'missing authenticated owner context' USING ERRCODE='42501';
      END IF;
      RETURN NEW;
    END $$`);
  for (const table of [
    'glyph_messages',
    'glyph_settings',
    'glyph_links',
    'glyph_events',
    'glyph_message_threads',
    'glyph_contacts',
    'glyph_label_imports',
  ]) {
    await h.sql(`CREATE TRIGGER fixture_bound_write BEFORE INSERT OR UPDATE ON ${table}
      FOR EACH ROW EXECUTE FUNCTION fixture_bound_write()`);
  }
});
afterAll(async () => {
  await h?.close();
});

test('signal readers require an owner even when foreign and archived message identifiers are supplied directly', async () => {
  const summaries = await messageSignalSummaries(first, [
    mine.id,
    theirs.id,
    archived.id,
  ]);
  expect([...summaries.keys()]).toEqual([mine.id]);
  expect(summaries.get(mine.id).clicks).toBe(1);
  expect(await messageLinkClickCounts(first, theirs.id)).toEqual(new Map());
  expect(await messageLinkClickCounts(first, archived.id)).toEqual(new Map());
  expect(await messageLinkClickCounts(first, mine.id)).toEqual(
    new Map([['https://example.org', 1]]),
  );
  expect(await messageSignalSummaries(first, [])).toEqual(new Map());
});

test('draft lifecycle and sent-event writes bind the authenticated owner instead of a supplied owner field', async () => {
  edge.proxy.mockImplementation((integration, path, ...rest) =>
    path.endsWith('/messages/send')
      ? json({ id: 'fixture_sent' })
      : defaultProvider(integration, path, ...rest),
  );
  const fields = {
    recipientEmail: 'recipient@example.invalid',
    recipientName: '',
    subject: 'Scoped draft',
    body: 'Hello https://example.org',
    trackOpens: true,
    trackClicks: true,
    ownerId: second,
  };
  const created = await h.request('/messages', {
    user: first,
    method: 'POST',
    body: fields,
  });
  const message = await created.json();
  expect(created.status, JSON.stringify(message)).toBe(201);
  expect(
    (
      await h.request(`/messages/${message.id}`, {
        user: first,
        method: 'PATCH',
        body: { ...fields, subject: 'Updated' },
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await h.request(`/messages/${message.id}/send`, {
        user: first,
        method: 'POST',
      })
    ).status,
  ).toBe(200);
  expect(
    (await h.request(`/messages/${message.id}`, { user: second })).status,
  ).toBe(404);
  const events = await h.sql(
    'SELECT count(*)::int AS count FROM glyph_events WHERE message_id=$1 AND type=$2',
    [message.id, 'sent'],
  );
  expect(events.rows[0].count).toBe(1);
  const another = await (
    await h.request('/messages', { user: first, method: 'POST', body: fields })
  ).json();
  expect(
    (
      await h.request(`/messages/${another.id}`, {
        user: first,
        method: 'DELETE',
      })
    ).status,
  ).toBe(204);
  const retained = await h.sql(
    'SELECT archived_at FROM glyph_messages WHERE id=$1',
    [another.id],
  );
  expect(retained.rows[0].archived_at).not.toBeNull();
});

test('mark-read and settings mutations carry owner context without changing foreign account data', async () => {
  const settings = await (await h.request('/settings', { user: first })).json();
  expect(
    (
      await h.request('/settings', {
        user: first,
        method: 'PATCH',
        body: { ...settings, trackOpens: false },
      })
    ).status,
  ).toBe(200);
  expect(
    (await h.request('/activity/read', { user: first, method: 'POST' })).status,
  ).toBe(200);
  const events = await h.sql(
    'SELECT message_id,read FROM glyph_events WHERE message_id=ANY($1::text[]) ORDER BY message_id',
    [[mine.id, theirs.id]],
  );
  expect(events.rows.find((row) => row.message_id === mine.id).read).toBe(true);
  expect(events.rows.find((row) => row.message_id === theirs.id).read).toBe(
    false,
  );
  const context = await h.sql(
    "SELECT nullif(current_setting('glyph.owner_id',true),'') AS owner",
  );
  expect(context.rows[0].owner).toBeNull();
});
