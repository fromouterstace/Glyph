import { and, eq, sql, type SQL } from 'drizzle-orm';
import {
  glyphCompanies,
  glyphContacts,
  glyphSalesforceCrmRecords,
  glyphSalesforceCrmSync,
} from '@workspace/db';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { withSharedReadTransaction } from './shared-read-database';
import {
  businessDomain,
  DOMAIN_PATTERN,
  PUBLIC_MAILBOX_DOMAINS,
} from './company-policy';

const LIMIT = 50;

function businessEmailDomain(email: SQL) {
  const domain = sql`lower(split_part(coalesce(${email}, ''), '@', 2))`;
  return sql`CASE WHEN length(${domain}) <= 253
    AND ${domain} ~ ${DOMAIN_PATTERN.source}
    AND ${domain} !~ '^[0-9]+([.][0-9]+)+$'
    AND NOT EXISTS (
      SELECT 1 FROM unnest(ARRAY[${sql.join(
        PUBLIC_MAILBOX_DOMAINS.map((host) => sql`${host}`),
        sql`, `,
      )}]::text[]) p(host)
      WHERE ${domain} = p.host OR ${domain} LIKE '%.' || p.host
    ) THEN ${domain} ELSE NULL END`;
}

function companyProfiles(ownerId: string, shared = false) {
  return sql`WITH domains AS (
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
  ), contact_profiles AS (
    SELECT d.domain AS id, d.domain, d.contact_count,
      coalesce(p.name, d.domain) AS name,
      coalesce(p.website, '') AS profile_website,
      coalesce(p.social_links, '[]'::jsonb) AS social_links,
      p.owner_id IS NOT NULL AS has_profile,
      CASE WHEN p.owner_id IS NOT NULL THEN p.owner_id = ${ownerId}
        ELSE EXISTS (SELECT 1 FROM glyph_contacts own WHERE own.owner_id = ${ownerId} AND lower(own.email_suffix) = d.domain)
      END AS can_edit
    FROM domains d LEFT JOIN LATERAL (
      SELECT profile.* FROM glyph_companies profile WHERE profile.domain = d.domain
        AND ${shared ? sql`true` : sql`profile.owner_id = ${ownerId}`}
      ORDER BY (profile.owner_id = ${ownerId}) DESC, profile.owner_id LIMIT 1
    ) p ON true
    WHERE p.archived_at IS NULL
  ), salesforce_leads AS (
    SELECT r.*,
      coalesce(${businessEmailDomain(sql`r.email`)}, r.company_key) AS grouping_key,
      coalesce(${businessEmailDomain(sql`r.email`)}, r.company_domain) AS grouping_domain
    FROM glyph_salesforce_crm_records r
    JOIN glyph_salesforce_crm_sync state
      ON state.object_type = 'Lead'
      AND state.organization_id = r.organization_id
    WHERE r.object_type = 'Lead' AND r.available = true
  ), salesforce_social_profiles AS (
    SELECT DISTINCT ON (r.grouping_key, link->>'platform')
      r.grouping_key, link->>'platform' AS platform, link
    FROM salesforce_leads r
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(r.social_links, '[]'::jsonb)) link
    ORDER BY r.grouping_key, link->>'platform', r.modified_at DESC NULLS LAST,
      r.salesforce_id, link->>'url'
  ), salesforce AS (
    SELECT r.grouping_key AS id, max(r.grouping_domain) AS domain,
      (array_agg(coalesce(r.company_name, r.company)
        ORDER BY r.modified_at DESC NULLS LAST, r.salesforce_id)
        FILTER (WHERE coalesce(r.company_name, r.company) IS NOT NULL))[1] AS name,
      (array_agg(nullif(r.website, '')
        ORDER BY r.modified_at DESC NULLS LAST, r.salesforce_id)
        FILTER (WHERE nullif(r.website, '') IS NOT NULL))[1] AS website,
      (SELECT jsonb_agg(profiles.link ORDER BY profiles.platform)
        FROM salesforce_social_profiles profiles
        WHERE profiles.grouping_key = r.grouping_key) AS social_links,
      count(*)::int AS contact_count
    FROM salesforce_leads r WHERE r.grouping_key IS NOT NULL
    GROUP BY r.grouping_key
  ), company_rows AS (
    SELECT coalesce(c.id, s.id) AS id, coalesce(c.domain, s.domain) AS domain,
      CASE WHEN c.has_profile THEN c.name
        ELSE coalesce(s.name, c.name) END AS name,
      CASE WHEN c.has_profile AND c.profile_website <> '' THEN c.profile_website
        WHEN s.website IS NOT NULL THEN s.website
        WHEN coalesce(c.domain, s.domain) IS NOT NULL
          THEN 'https://' || coalesce(c.domain, s.domain)
        ELSE '' END AS website,
      CASE WHEN coalesce(c.domain, s.domain) IS NULL THEN false
        WHEN c.has_profile AND c.profile_website <> '' THEN false
        ELSE s.website IS NULL END AS website_suggested,
      (SELECT coalesce(jsonb_agg(profiles.link ORDER BY profiles.platform), '[]'::jsonb)
        FROM (
          SELECT DISTINCT ON (link->>'platform') link, link->>'platform' AS platform
          FROM jsonb_array_elements(
            coalesce(c.social_links, '[]'::jsonb) || coalesce(s.social_links, '[]'::jsonb)
          ) WITH ORDINALITY AS links(link, position)
          ORDER BY link->>'platform', position
        ) profiles) AS social_links,
      coalesce(c.contact_count, 0) + coalesce(s.contact_count, 0) AS contact_count,
      coalesce(c.can_edit, false) AS can_edit
    FROM contact_profiles c FULL OUTER JOIN salesforce s ON s.id = c.id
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
  id: string;
  domain: string | null;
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
    id: row.id,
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
  const filter = sql`(coalesce(p.domain, '') ILIKE ${pattern} OR p.name ILIKE ${pattern})`;
  const orderBy =
    sort === 'recent'
      ? sql`last_communication_at DESC NULLS LAST, lower(p.name), p.domain NULLS LAST, p.id`
      : sort === 'days'
        ? sql`last_communication_at ASC NULLS LAST, lower(p.name), p.domain NULLS LAST, p.id`
        : sql`lower(p.name), p.domain NULLS LAST, p.id`;
  const read = shared ? withSharedReadTransaction : withOwnerTransaction;
  const [rows, totals] = await read(ownerId, async (database) => {
    const rows =
      await database.execute<CompanyRow>(sql`${companyProfiles(ownerId, shared)}
      SELECT p.*, ${communication(ownerId, shared)} AS last_communication_at FROM company_rows p
      WHERE ${filter} ORDER BY ${orderBy} LIMIT ${LIMIT} OFFSET ${offset}`);
    const totals = await database.execute<{
      total: number;
    }>(sql`${companyProfiles(ownerId, shared)}
      SELECT count(*)::int AS total FROM company_rows p WHERE ${filter}`);
    return [rows, totals] as const;
  });
  return {
    companies: rows.rows.map(present),
    total: totals.rows[0].total,
    offset,
    limit: LIMIT,
  };
}

export async function companyResearchCatalog(ownerId: string, cursor: string) {
  return readResearchCatalog(ownerId, cursor);
}

export async function companyResearchBaseline(ownerId: string) {
  return readResearchCatalog(ownerId);
}

async function readResearchCatalog(ownerId: string, cursor?: string) {
  return withSharedReadTransaction(ownerId, async (database) => {
    const rows = await database.execute<{
      id: string;
      name: string;
      domain: string | null;
      website: string;
    }>(sql`${companyProfiles(ownerId, true)}
      SELECT id, coalesce(name, domain, id) AS name, domain, website FROM company_rows
      WHERE ${cursor === undefined ? sql`true` : sql`id > ${cursor}`}
      ORDER BY id ${cursor === undefined ? sql`` : sql`LIMIT 200`}`);
    return rows.rows;
  });
}

export async function companyResearchIdentity(
  ownerId: string,
  companyId: string,
) {
  return withSharedReadTransaction(ownerId, (database) =>
    readCompanySummary(database, ownerId, companyId, true),
  );
}

async function readCompanySummary(
  database: OwnerTransaction,
  ownerId: string,
  companyId: string,
  shared = false,
) {
  const id =
    businessDomain(companyId) ??
    (/^sf-[a-f0-9]{32}$/.test(companyId) ? companyId : null);
  if (!id) return null;
  const rows =
    await database.execute<CompanyRow>(sql`${companyProfiles(ownerId, shared)}
    SELECT p.*, ${communication(ownerId, shared)} AS last_communication_at
    FROM company_rows p WHERE p.id = ${id}`);
  return rows.rows[0] ? present(rows.rows[0]) : null;
}

export async function companyDetail(
  ownerId: string,
  companyId: string,
  offset: number,
  shared = false,
) {
  const read = shared ? withSharedReadTransaction : withOwnerTransaction;
  return read(ownerId, (database) =>
    readCompanyDetail(database, ownerId, companyId, offset, shared),
  );
}

async function readCompanyDetail(
  database: OwnerTransaction,
  ownerId: string,
  companyId: string,
  offset: number,
  shared: boolean,
) {
  const company = await readCompanySummary(
    database,
    ownerId,
    companyId,
    shared,
  );
  if (!company) return null;
  const contacts = await database
    .select()
    .from(glyphContacts)
    .where(
      and(
        company.domain ? undefined : sql`false`,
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
  const [syncState] = await database
    .select({ organizationId: glyphSalesforceCrmSync.organizationId })
    .from(glyphSalesforceCrmSync)
    .where(eq(glyphSalesforceCrmSync.objectType, 'Lead'));
  const sfFilter = and(
    eq(glyphSalesforceCrmRecords.objectType, 'Lead'),
    eq(glyphSalesforceCrmRecords.available, true),
    sql`coalesce(${businessEmailDomain(sql`${glyphSalesforceCrmRecords.email}`)},
      ${glyphSalesforceCrmRecords.companyKey}) = ${company.id}`,
    syncState?.organizationId
      ? eq(glyphSalesforceCrmRecords.organizationId, syncState.organizationId)
      : sql`false`,
  );
  const [salesforceContacts, salesforceCount] = await Promise.all([
    database
      .select({
        id: glyphSalesforceCrmRecords.salesforceId,
        name: glyphSalesforceCrmRecords.name,
        email: glyphSalesforceCrmRecords.email,
        title: glyphSalesforceCrmRecords.title,
        phone: glyphSalesforceCrmRecords.phone,
        stage: glyphSalesforceCrmRecords.stage,
        optedOut: glyphSalesforceCrmRecords.optedOut,
      })
      .from(glyphSalesforceCrmRecords)
      .where(sfFilter)
      .orderBy(
        glyphSalesforceCrmRecords.name,
        glyphSalesforceCrmRecords.salesforceId,
      )
      .limit(LIMIT)
      .offset(offset),
    database
      .select({ total: sql<number>`count(*)::int` })
      .from(glyphSalesforceCrmRecords)
      .where(sfFilter),
  ]);
  return {
    company,
    contacts: contacts.map(({ ownerId: _ownerId, ...contact }) => ({
      ...contact,
      canEdit: _ownerId === ownerId,
      createdAt: contact.createdAt.toISOString(),
    })),
    totalContacts: company.contactCount - salesforceCount[0].total,
    contactOffset: offset,
    contactLimit: LIMIT,
    salesforceContacts,
    totalSalesforceContacts: salesforceCount[0].total,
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
  const business = businessDomain(domain);
  if (!business) return null;
  return withOwnerTransaction(ownerId, (database) =>
    writeCompany(database, ownerId, business, profile),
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
    .values({ ownerId, domain: company.domain ?? domain, ...profile })
    .onConflictDoUpdate({
      target: [glyphCompanies.ownerId, glyphCompanies.domain],
      set: profile,
    });
  return readCompanySummary(database, ownerId, company.id);
}

export async function archiveCompany(ownerId: string, domain: string) {
  const business = businessDomain(domain);
  if (!business) return null;
  return withOwnerTransaction(ownerId, async (database) => {
    const company = await readCompanySummary(database, ownerId, business);
    if (!company || !company.domain) return null;
    const archivedAt = new Date();
    await database
      .insert(glyphCompanies)
      .values({
        ownerId,
        domain: company.domain,
        name: company.name || company.domain,
        archivedAt,
      })
      .onConflictDoUpdate({
        target: [glyphCompanies.ownerId, glyphCompanies.domain],
        set: { archivedAt },
      });
    return {
      domain: company.domain,
      archivedAt: archivedAt.toISOString(),
    };
  });
}

export async function archiveCompaniesBefore(ownerId: string, before: Date) {
  const archivedAt = new Date();
  return withOwnerTransaction(ownerId, async (database) => {
    const rows = await database.execute<{ domain: string }>(sql`
      WITH eligible AS (
        SELECT lower(c.email_suffix) AS domain
        FROM glyph_contacts c
        WHERE c.owner_id = ${ownerId}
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
        HAVING max(c.created_at) < ${before}
      )
      INSERT INTO glyph_companies (owner_id, domain, name, archived_at)
      SELECT ${ownerId}, e.domain, e.domain, ${archivedAt}
      FROM eligible e
      WHERE NOT EXISTS (
        SELECT 1 FROM glyph_companies existing
        WHERE existing.owner_id = ${ownerId}
          AND existing.domain = e.domain
          AND existing.archived_at IS NOT NULL
      )
      ON CONFLICT (owner_id, domain)
      DO UPDATE SET archived_at = EXCLUDED.archived_at
      WHERE glyph_companies.archived_at IS NULL
      RETURNING domain
    `);
    return {
      archivedCount: rows.rows.length,
      before: before.toISOString(),
    };
  });
}
