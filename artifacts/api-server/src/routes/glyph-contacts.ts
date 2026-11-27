import { Router } from 'express';
import { getAuth } from '@clerk/express';
import { and, count, ilike, or, sql } from 'drizzle-orm';
import { glyphContacts } from '@workspace/db';
import { withSharedReadTransaction } from '../lib/shared-read-database';
import {
  ListContactsQueryParams,
  ListContactsResponse,
  GetLabelImportResponse,
  GetContactDetailQueryParams,
  GetContactDetailResponse,
  GetContactDetailParams,
} from '@workspace/api-zod';
import { labelImportStatus, syncLabelImport } from '../lib/gmail-label-import';
import { logSafeError } from '../lib/logger';
import { contactDetail } from '../lib/contact-detail';

// Nested inside glyphRouter's authenticated/same-origin/mailbox boundary.
const router = Router();
router.get('/glyph/contacts/:id', async (req, res) => {
  const path = GetContactDetailParams.safeParse(req.params);
  if (!path.success) {
    res.status(404).json({ error: 'Contact not found.' });
    return;
  }
  const parsed = GetContactDetailQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid correspondence pagination.' });
    return;
  }
  const data = await contactDetail(
    getAuth(req).userId!,
    path.data.id,
    parsed.data.messageOffset ?? 0,
    parsed.data.eventOffset ?? 0,
    true,
  );
  if (!data) {
    res.status(404).json({ error: 'Contact not found.' });
    return;
  }
  res.json(GetContactDetailResponse.parse(data));
});
router.get('/glyph/contacts', async (req, res) => {
  const parsed = ListContactsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid contact filters.' });
    return;
  }
  const { offset = 0, search, sort = 'name' } = parsed.data;
  const pattern = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : null;
  const lastCommunicationTimestamp = sql`(
    SELECT max(greatest(m.sent_at, (
      SELECT max(e.occurred_at) FROM glyph_events e
      WHERE e.message_id = m.id AND e.type IN ('sent', 'reply')
    )))
    FROM glyph_messages m
    WHERE m.owner_id = ${glyphContacts.ownerId}
      AND m.status = 'sent' AND m.archived_at IS NULL
      AND EXISTS (
        SELECT 1 FROM unnest(
          ARRAY[m.recipient_email] || m.to_emails || m.cc_emails || m.bcc_emails
        ) participant(address)
        WHERE lower(participant.address) = lower(${glyphContacts.email})
      )
  )`;
  const predicate = and(
    pattern
      ? or(
          ilike(glyphContacts.firstName, pattern),
          ilike(glyphContacts.lastName, pattern),
          ilike(glyphContacts.email, pattern),
          ilike(glyphContacts.emailSuffix, pattern),
        )
      : undefined,
  );
  const alphabetical = [
    sql`CASE WHEN btrim(${glyphContacts.firstName} || ' ' || ${glyphContacts.lastName}) = '' THEN 1 ELSE 0 END`,
    sql`lower(btrim(${glyphContacts.firstName} || ' ' || ${glyphContacts.lastName}))`,
    sql`lower(${glyphContacts.email})`,
    glyphContacts.id,
  ];
  const ordering =
    sort === 'recent'
      ? [sql`${lastCommunicationTimestamp} DESC NULLS LAST`, ...alphabetical]
      : sort === 'days'
        ? [sql`${lastCommunicationTimestamp} ASC NULLS LAST`, ...alphabetical]
        : alphabetical;
  const [rows, [totals]] = await withSharedReadTransaction(
    getAuth(req).userId!,
    async (database) => {
      const rows = await database
        .select({
          id: glyphContacts.id,
          ownerId: glyphContacts.ownerId,
          firstName: glyphContacts.firstName,
          lastName: glyphContacts.lastName,
          email: glyphContacts.email,
          emailSuffix: glyphContacts.emailSuffix,
          createdAt: glyphContacts.createdAt,
          lastCommunicationAt: sql<
            string | null
          >`${lastCommunicationTimestamp}::text`,
        })
        .from(glyphContacts)
        .where(predicate)
        .orderBy(...ordering)
        .limit(50)
        .offset(offset);
      const totals = await database
        .select({ count: count() })
        .from(glyphContacts)
        .where(predicate);
      return [rows, totals] as const;
    },
  );
  res.json(
    ListContactsResponse.parse({
      contacts: rows.map(({ ownerId, ...row }) => {
        const lastCommunicationAt = row.lastCommunicationAt
          ? new Date(row.lastCommunicationAt).toISOString()
          : null;
        return {
          ...row,
          canEdit: ownerId === getAuth(req).userId!,
          createdAt: row.createdAt.toISOString(),
          lastCommunicationAt,
          daysSinceLastCommunication: lastCommunicationAt
            ? Math.max(
                0,
                Math.floor(
                  (Date.now() - new Date(lastCommunicationAt).getTime()) /
                    86_400_000,
                ),
              )
            : null,
        };
      }),
      total: totals.count,
      offset,
      limit: 50,
    }),
  );
});
router.get('/glyph/label-import', async (req, res) => {
  res.json(
    GetLabelImportResponse.parse(await labelImportStatus(getAuth(req).userId!)),
  );
});
router.post('/glyph/label-import', async (req, res) => {
  try {
    res.json(
      GetLabelImportResponse.parse(await syncLabelImport(getAuth(req).userId!)),
    );
  } catch (error) {
    logSafeError(req.log, error, 'Gmail label import deferred', 'warn');
    res.status(502).json({
      error:
        'Gmail label import could not finish. Check your connection and retry; stored emails are preserved.',
    });
  }
});
export default router;
