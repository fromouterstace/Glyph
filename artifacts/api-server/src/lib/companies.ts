import { and, eq, sql } from 'drizzle-orm';
import { glyphCompanies, glyphContacts } from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { withSharedReadTransaction } from './shared-read-database';
import {
  businessDomain,
  DOMAIN_PATTERN,
  PUBLIC_MAILBOX_DOMAINS,
} from './company-policy';

const LIMIT = 50;

export function ownedCompanyDomainsQuery(ownerId: string) {
  return sql`${domains(ownerId)} SELECT domain FROM domains`;
}

function domains(ownerId: string, shared = false) {
  return sql`WITH contact_domains AS (
    SELECT lower(c.email_suffix) AS domain, count(*)::int AS contact_count
    FROM glyph_contacts c WHERE ${shared ? sql`true` : sql`c.owner_id = ${ownerId}`}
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
  ), domains AS (
    SELECT domain, sum(contact_count)::int AS contact_count FROM (
      SELECT domain, contact_count FROM contact_domains
      UNION ALL
      SELECT domain, 0 FROM glyph_companies
      WHERE ${shared ? sql`true` : sql`owner_id = ${ownerId}`}
    ) candidates
    WHERE length(domain) <= 253 AND domain ~ ${DOMAIN_PATTERN.source}
      AND domain !~ '^[0-9]+([.][0-9]+)+$'
      AND NOT EXISTS (
        SELECT 1 FROM unnest(ARRAY[${sql.join(
          PUBLIC_MAILBOX_DOMAINS.map((host) => sql`${host}`),
          sql`, `,
        )}]::text[]) p(host)
        WHERE domain = p.host OR domain LIKE '%.' || p.host
      )
    GROUP BY domain
  ), profiles AS (
    SELECT d.domain, d.contact_count,
      coalesce(p.name, d.domain) AS name,
      coalesce(nullif(p.website, ''), 'https://' || d.domain) AS website,
      coalesce(p.website, '') = '' AS website_suggested,
      coalesce(p.social_links, '[]'::jsonb) AS social_links,
      CASE WHEN p.owner_id IS NOT NULL THEN p.owner_id = ${ownerId}
        ELSE EXISTS (SELECT 1 FROM glyph_contacts own WHERE own.owner_id = ${ownerId} AND lower(own.email_suffix) = d.domain)
      END AS can_edit
    FROM domains d LEFT JOIN LATERAL (
      SELECT profile.* FROM glyph_companies profile WHERE profile.domain = d.domain
        AND ${shared ? sql`true` : sql`profile.owner_id = ${ownerId}`}
      ORDER BY (profile.owner_id = ${ownerId}) DESC, profile.owner_id LIMIT 1
    ) p ON true
  )`;
}

const communication = (ownerId: string, shared = false) => sql`(
  SELECT max(greatest(m.sent_at,
    (SELECT max(e.occurred_at) FROM glyph_events e WHERE e.message_id = m.id AND e.type IN ('sent', 'reply'))))::text
  FROM glyph_messages m
  WHERE ${shared ? sql`true` : sql`m.owner_id = ${ownerId}`} AND m.status = 'sent' AND m.archived_at IS NULL
  AND EXISTS (
    SELECT 1 FROM glyph_contacts c
    WHERE c.owner_id = m.owner_id AND lower(c.email_suffix) = p.domain
      AND lower(split_part(c.email, '@', 2)) = p.domain
      AND EXISTS (
        SELECT 1 FROM unnest(ARRAY[m.recipient_email] || m.to_emails || m.cc_emails || m.bcc_emails) address
        WHERE lower(address) = lower(c.email)
      )
  )
)`;

type CompanyRow = {
  can_edit: boolean;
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
    canEdit: row.can_edit,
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
  shared = false,
) {
  const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  const filter = sql`(p.domain ILIKE ${pattern} OR p.name ILIKE ${pattern})`;
  const orderBy =
    sort === 'recent'
      ? sql`last_communication_at DESC NULLS LAST, lower(p.name), p.domain`
      : sort === 'days'
        ? sql`last_communication_at ASC NULLS LAST, lower(p.name), p.domain`
        : sql`lower(p.name), p.domain`;
  const read = shared ? withSharedReadTransaction : withOwnerTransaction;
  const [rows, totals] = await read(ownerId, async (database) => {
    const rows =
      await database.execute<CompanyRow>(sql`${domains(ownerId, shared)}
      SELECT p.*, ${communication(ownerId, shared)} AS last_communication_at FROM profiles p
      WHERE ${filter} ORDER BY ${orderBy} LIMIT ${LIMIT} OFFSET ${offset}`);
    const totals = await database.execute<{
      total: number;
    }>(sql`${domains(ownerId, shared)}
      SELECT count(*)::int AS total FROM profiles p WHERE ${filter}`);
    return [rows, totals] as const;
  });
  return {
    companies: rows.rows.map(present),
    total: totals.rows[0].total,
    offset,
    limit: LIMIT,
  };
}

async function readCompanySummary(
  database: OwnerTransaction,
  ownerId: string,
  value: string,
  shared = false,
) {
  const domain = businessDomain(value);
  if (!domain) return null;
  const rows =
    await database.execute<CompanyRow>(sql`${domains(ownerId, shared)}
    SELECT p.*, ${communication(ownerId, shared)} AS last_communication_at
    FROM profiles p WHERE p.domain = ${domain}`);
  return rows.rows[0] ? present(rows.rows[0]) : null;
}

export async function companyDetail(
  ownerId: string,
  domain: string,
  offset: number,
  shared = false,
) {
  const read = shared ? withSharedReadTransaction : withOwnerTransaction;
  return read(ownerId, (database) =>
    readCompanyDetail(database, ownerId, domain, offset, shared),
  );
}

async function readCompanyDetail(
  database: OwnerTransaction,
  ownerId: string,
  domain: string,
  offset: number,
  shared: boolean,
) {
  const company = await readCompanySummary(database, ownerId, domain, shared);
  if (!company) return null;
  const contacts = await database
    .select()
    .from(glyphContacts)
    .where(
      and(
        shared ? undefined : eq(glyphContacts.ownerId, ownerId),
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
      canEdit: _ownerId === ownerId,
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

export async function createCompany(
  ownerId: string,
  domain: string,
  name: string,
) {
  return withOwnerTransaction(ownerId, async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${'companies:' + ownerId}))`,
    );
    const [{ count }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(glyphCompanies)
      .where(eq(glyphCompanies.ownerId, ownerId));
    if (count >= 500)
      return {
        status: 429,
        error: 'Save at most 500 company profiles per account.',
      } as const;
    const rows = await tx
      .insert(glyphCompanies)
      .values({
        ownerId,
        domain,
        name,
        website: '',
      })
      .onConflictDoNothing()
      .returning({ domain: glyphCompanies.domain });
    if (!rows.length)
      return {
        status: 409,
        error: 'This company is already saved for your account.',
      } as const;
    return {
      status: 201,
      company: await readCompanySummary(tx, ownerId, domain),
    } as const;
  });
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
