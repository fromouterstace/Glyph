import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  jsonb,
  timestamp,
  primaryKey,
  check,
} from 'drizzle-orm/pg-core';

/** Optional owner-local overrides; company membership is derived from contacts. */
export const glyphCompanies = pgTable(
  'glyph_companies',
  {
    ownerId: text('owner_id').notNull(),
    domain: text('domain').notNull(),
    name: text('name').notNull(),
    website: text('website').notNull().default(''),
    socialLinks: jsonb('social_links')
      .$type<{ platform: string; url: string }[]>()
      .notNull()
      .default([]),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.domain] }),
    check(
      'glyph_companies_name_check',
      sql`length(btrim(${t.name})) between 1 and 200`,
    ),
    check(
      'glyph_companies_domain_check',
      sql`${t.domain} = lower(${t.domain}) and length(${t.domain}) between 3 and 253`,
    ),
    check(
      'glyph_companies_social_links_check',
      sql`jsonb_typeof(${t.socialLinks}) = 'array' and jsonb_array_length(${t.socialLinks}) <= 5`,
    ),
    check(
      'glyph_companies_social_links_semantics_check',
      sql`NOT jsonb_path_exists(
        ${t.socialLinks},
        '$[*] ? (
          @.type() != "object" ||
          !exists(@.platform) ||
          @.platform.type() != "string" ||
          !exists(@.url) ||
          @.url.type() != "string" ||
          !(
            (@.platform == "linkedin" && @.url like_regex "^https://(www[.])?linkedin[.]com/[^/?#].*") ||
            (@.platform == "x" && @.url like_regex "^https://(www[.])?(x[.]com|twitter[.]com)/[^/?#].*") ||
            (@.platform == "facebook" && @.url like_regex "^https://(www[.])?facebook[.]com/[^/?#].*") ||
            (@.platform == "instagram" && @.url like_regex "^https://(www[.])?instagram[.]com/[^/?#].*") ||
            (@.platform == "youtube" && @.url like_regex "^https://(www[.])?youtube[.]com/[^/?#].*")
          )
        )'
      )`,
    ),
  ],
);
