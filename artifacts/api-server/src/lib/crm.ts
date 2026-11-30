import { and, eq, sql } from 'drizzle-orm';
import { glyphContacts, glyphCrmRecords } from '@workspace/db';
import { withOwnerTransaction } from './owner-database';
import { withSharedReadTransaction } from './shared-read-database';
import { automaticCrmStage, opportunityStages } from './crm-policy';
import { hashOAuthValue } from './gmail-oauth-config';
import { z } from 'zod';
import {
  UpdateCrmRecordBody,
  ListCrmRecordsResponse,
  ListCrmRecordsQueryParams,
} from '@workspace/api-zod';

type CrmInput = z.infer<typeof UpdateCrmRecordBody>;
type CrmRecord = z.infer<typeof ListCrmRecordsResponse>['items'][number];
type ListCrmRecordsParams = z.infer<typeof ListCrmRecordsQueryParams>;

type EvidenceRow = {
  owner_id: string;
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  email_suffix: string;
  salesforce_lead_id: string | null;
  stage: CrmRecord['stage'];
  closed_outcome: CrmRecord['closedOutcome'];
  notes: string | null;
  updated_at: string | null;
  sent: number;
  opens: number;
  clicks: number;
  replies: number;
  last_contact_at: string | null;
};

/** Database evidence only: reads never call Gmail or mutate classification. */
export async function listCrmRecords(
  ownerId: string,
  filters: ListCrmRecordsParams,
  shared = false,
) {
  const read = shared ? withSharedReadTransaction : withOwnerTransaction;
  return read(ownerId, async (database) => {
    const rows = await database.execute<EvidenceRow>(sql`
      select c.id, c.owner_id, c.first_name, c.last_name, c.email, c.email_suffix,
        (select case when count(distinct sf.salesforce_id) = 1
          then min(sf.salesforce_id) else null end
          from glyph_salesforce_crm_records sf
          join glyph_salesforce_settings s
            on s.owner_id=${ownerId} and s.organization_id=sf.organization_id
          where sf.object_type='Lead' and sf.available=true
            and lower(sf.email)=lower(c.email)) as salesforce_lead_id,
        r.stage, r.closed_outcome, r.notes, r.updated_at::text,
        coalesce(m.sent, 0)::int as sent, coalesce(m.opens, 0)::int as opens,
        coalesce(m.clicks, 0)::int as clicks, coalesce(m.replies, 0)::int as replies,
        m.last_contact_at
      from glyph_contacts c
      left join glyph_crm_records r on r.owner_id=c.owner_id and r.contact_email=c.email
      left join lateral (
        select count(*)::int as sent,
          coalesce(sum(e.opens),0)::int as opens, coalesce(sum(e.clicks),0)::int as clicks,
          coalesce(sum(e.replies),0)::int as replies, max(msg.sent_at)::text as last_contact_at
        from glyph_messages msg
        left join glyph_message_threads thread on thread.message_id=msg.id
        left join lateral (
          select count(*) filter (where type='open') as opens,
            count(*) filter (where type='click') as clicks,
            count(*) filter (where type='reply' and
              cardinality(msg.to_emails || msg.cc_emails || msg.bcc_emails) <= 1) as replies
          from glyph_events where message_id=msg.id
        ) e on true
        where msg.owner_id=c.owner_id and msg.archived_at is null and msg.status='sent'
          and lower(coalesce(thread.sender_email,'')) <> c.email
          and (lower(msg.recipient_email)=c.email or c.email=any(msg.to_emails || msg.cc_emails || msg.bcc_emails))
      ) m on true
      where ${shared ? sql`true` : sql`c.owner_id=${ownerId}`}
      order by lower(c.last_name), lower(c.first_name), c.id`);
    const bookings = await database.execute<{
      guest_email_hash: string;
      owner_id: string;
      booked: number;
    }>(sql`
      select owner_id, guest_email_hash, count(*)::int as booked from glyph_calendar_booking_offers
      where ${shared ? sql`true` : sql`owner_id=${ownerId}`} and state='booked' group by owner_id, guest_email_hash`);
    const bookedByHash = new Map(
      bookings.rows.map((row) => [
        row.owner_id + ':' + row.guest_email_hash,
        row.booked,
      ]),
    );
    const search = filters.search?.toLowerCase().trim() ?? '';
    const items = rows.rows
      .map((row): CrmRecord => {
        const evidence = {
          sent: row.sent,
          opens: row.opens,
          clicks: row.clicks,
          replies: row.replies,
          booked:
            bookedByHash.get(row.owner_id + ':' + hashOAuthValue(row.email)) ??
            0,
        };
        const automaticStage = automaticCrmStage(
          evidence,
        ) as CrmRecord['stage'];
        return {
          contactId: row.id,
          canEdit: row.owner_id === ownerId,
          name: `${row.first_name} ${row.last_name}`.trim() || row.email,
          email: row.email,
          salesforceLeadId: row.salesforce_lead_id,
          company: row.email_suffix,
          stage: row.stage ?? automaticStage,
          automaticStage,
          manual: row.stage !== null,
          closedOutcome: row.closed_outcome,
          notes: row.notes ?? '',
          updatedAt: row.updated_at,
          lastContactAt: row.last_contact_at,
          ...evidence,
        };
      })
      .filter(
        (row) =>
          opportunityStages.has(row.stage ?? '') ===
            (filters.section === 'opportunities') &&
          (!filters.stage || row.stage === filters.stage) &&
          `${row.name} ${row.email} ${row.company} ${row.salesforceLeadId ?? ''}`
            .toLowerCase()
            .includes(search),
      );
    const offset = filters.offset ?? 0;
    return {
      items: items.slice(offset, offset + 50),
      total: items.length,
      offset,
      limit: 50,
    };
  });
}

export async function updateCrmRecord(
  ownerId: string,
  contactId: string,
  input: CrmInput,
) {
  return withOwnerTransaction(ownerId, async (database) => {
    const [contact] = await database
      .select()
      .from(glyphContacts)
      .where(
        and(
          eq(glyphContacts.ownerId, ownerId),
          eq(glyphContacts.id, contactId),
        ),
      );
    if (!contact) return null;
    await database
      .insert(glyphCrmRecords)
      .values({ ownerId, contactEmail: contact.email, ...input })
      .onConflictDoUpdate({
        target: [glyphCrmRecords.ownerId, glyphCrmRecords.contactEmail],
        set: { ...input, updatedAt: new Date() },
      });
    return { contactId };
  });
}
