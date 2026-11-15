import { and, eq, sql } from 'drizzle-orm';
import { glyphCompanies, glyphContacts } from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import {
  businessDomain,
  DOMAIN_PATTERN,
  PUBLIC_MAILBOX_DOMAINS,
} from './company-policy';

const LIMIT = 50;

function domains(ownerId: string) {
  return sql`WITH domains AS (
    SELECT lower(c.email_suffix) AS domain, count(*)::int AS contact_count
    FROM glyph_contacts c WHERE c.owner_id = ${ownerId}
      AND length(c.email_suffix) <= 253
      AND lower(c.email_suffix) ~ ${DOMAIN_PATTERN.source}
      AND lower(c.email_suffix) !~ '^[0-9]+([.][0-9]+)+$'
      AND lower(split_part(c.email, '@', 2)) = lower(c.email_suffix)
      AND NOT EXISTS (
        SELECT 1 FROM unnest(ARRAY[${sql.join(
          PUBLIC_MAILBOX_DOMAINS.map((host) => sql`${host}`),
          sql`, `,
        )}]::text[]) p(host)
        WHERE lower(c.email_suffix) = p.host OR lower(c.email_suffix) LIKE '%.' || p.host
      )
    GROUP BY lower(c.email_suffix)
  ), profiles AS (
    SELECT d.domain, d.contact_count,
      coalesce(p.name, d.domain) AS name,
      coalesce(nullif(p.website, ''), 'https://' || d.domain) AS website,
      coalesce(p.website, '') = '' AS website_suggested,
      coalesce(p.social_links, '[]'::jsonb) AS social_links
    FROM domains d LEFT JOIN glyph_companies p ON p.owner_id = ${ownerId} AND p.domain = d.domain
  )`;
}

const communication = (ownerId: string) => sql`(
  SELECT max(greatest(m.sent_at,
    (SELECT max(e.occurred_at) FROM glyph_events e WHERE e.message_id = m.id AND e.type IN ('sent', 'reply'))))::text
  FROM glyph_messages m
  WHERE m.owner_id = ${ownerId} AND m.status = 'sent' AND m.archived_at IS NULL
  AND EXISTS (
    SELECT 1 FROM glyph_contacts c
    WHERE c.owner_id = ${ownerId} AND lower(c.email_suffix) = p.domain
      AND lower(split_part(c.email, '@', 2)) = p.domain
      AND EXISTS (
        SELECT 1 FROM unnest(ARRAY[m.recipient_email] || m.to_emails || m.cc_emails || m.bcc_emails) address
        WHERE lower(address) = lower(c.email)
      )
  )
)`;

type CompanyRow = {
  domain: string;
  name: string;
  website: string;
  website_suggested: boolean;
  social_links: { platform: string; url: string }[];
  contact_count: number;
  last_communication_at: string | null;
};

function present(row: CompanyRow) {
  const last = row.last_communication_at
    ? new Date(row.last_communication_at)
    : null;
  return {
    domain: row.domain,
    name: row.name,
    website: row.website,
    websiteSuggested: row.website_suggested,
    socialLinks: row.social_links,
    contactCount: row.contact_count,
    lastCommunicationAt: last?.toISOString() ?? null,
    daysSinceLastCommunication: last
      ? Math.max(0, Math.floor((Date.now() - last.getTime()) / 86_400_000))
      : null,
  };
}

export async function listCompanies(
  ownerId: string,
  offset: number,
  search = '',
  sort: 'name' | 'recent' | 'days' = 'name',
) {
  const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  const filter = sql`(p.domain ILIKE ${pattern} OR p.name ILIKE ${pattern})`;
  const orderBy =
    sort === 'recent'
      ? sql`last_communication_at DESC NULLS LAST, lower(p.name), p.domain`
      : sort === 'days'
        ? sql`last_communication_at ASC NULLS LAST, lower(p.name), p.domain`
        : sql`lower(p.name), p.domain`;
  const [rows, totals] = await withOwnerTransaction(
    ownerId,
    async (database) => {
      const rows = await database.execute<CompanyRow>(sql`${domains(ownerId)}
      SELECT p.*, ${communication(ownerId)} AS last_communication_at FROM profiles p
      WHERE ${filter} ORDER BY ${orderBy} LIMIT ${LIMIT} OFFSET ${offset}`);
      const totals = await database.execute<{
        total: number;
      }>(sql`${domains(ownerId)}
      SELECT count(*)::int AS total FROM profiles p WHERE ${filter}`);
      return [rows, totals] as const;
    },
  );
  return {
    companies: rows.rows.map(present),
    total: totals.rows[0].total,
    offset,
    limit: LIMIT,
  };
}

export async function companySummary(ownerId: string, value: string) {
  return withOwnerTransaction(ownerId, (database) =>
    readCompanySummary(database, ownerId, value),
  );
}

async function readCompanySummary(
  database: OwnerTransaction,
  ownerId: string,
  value: string,
) {
  const domain = businessDomain(value);
  if (!domain) return null;
  const rows = await database.execute<CompanyRow>(sql`${domains(ownerId)}
    SELECT p.*, ${communication(ownerId)} AS last_communication_at
    FROM profiles p WHERE p.domain = ${domain}`);
  return rows.rows[0] ? present(rows.rows[0]) : null;
}

export async function companyDetail(
  ownerId: string,
  domain: string,
  offset: number,
) {
  return withOwnerTransaction(ownerId, (database) =>
    readCompanyDetail(database, ownerId, domain, offset),
  );
}

async function readCompanyDetail(
  database: OwnerTransaction,
  ownerId: string,
  domain: string,
  offset: number,
) {
  const company = await readCompanySummary(database, ownerId, domain);
  if (!company) return null;
  const contacts = await database
    .select()
    .from(glyphContacts)
    .where(
      and(
        eq(glyphContacts.ownerId, ownerId),
        sql`lower(${glyphContacts.emailSuffix}) = ${company.domain}`,
        sql`lower(split_part(${glyphContacts.email}, '@', 2)) = ${company.domain}`,
      ),
    )
    .orderBy(
      glyphContacts.lastName,
      glyphContacts.firstName,
      glyphContacts.email,
      glyphContacts.id,
    )
    .limit(LIMIT)
    .offset(offset);
  return {
    company,
    contacts: contacts.map(({ ownerId: _ownerId, ...contact }) => ({
      ...contact,
      createdAt: contact.createdAt.toISOString(),
    })),
    totalContacts: company.contactCount,
    contactOffset: offset,
    contactLimit: LIMIT,
  };
}

export async function saveCompany(
  ownerId: string,
  domain: string,
  profile: Pick<
    typeof glyphCompanies.$inferInsert,
    'name' | 'website' | 'socialLinks'
  >,
) {
  return withOwnerTransaction(ownerId, (database) =>
    writeCompany(database, ownerId, domain, profile),
  );
}

async function writeCompany(
  database: OwnerTransaction,
  ownerId: string,
  domain: string,
  profile: Pick<
    typeof glyphCompanies.$inferInsert,
    'name' | 'website' | 'socialLinks'
  >,
) {
  const company = await readCompanySummary(database, ownerId, domain);
  if (!company) return null;
  await database
    .insert(glyphCompanies)
    .values({ ownerId, domain: company.domain, ...profile })
    .onConflictDoUpdate({
      target: [glyphCompanies.ownerId, glyphCompanies.domain],
      set: profile,
    });
  return readCompanySummary(database, ownerId, company.domain);
}
