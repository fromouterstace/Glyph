import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { glyphEvents } from './glyph';

const instant = (name: string) => timestamp(name, { withTimezone: true });

/** Technical metadata for one open or click. Raw values are encrypted and expire. */
export const glyphEventTelemetry = pgTable(
  'glyph_event_telemetry',
  {
    eventId: text('event_id')
      .primaryKey()
      .references(() => glyphEvents.id),
    ownerId: text('owner_id').notNull(),
    ipCiphertext: text('ip_ciphertext'),
    userAgentCiphertext: text('user_agent_ciphertext'),
    ipHash: text('ip_hash'),
    asn: integer('asn'),
    networkProvider: text('network_provider'),
    networkType: text('network_type').notNull().default('unknown'),
    isProxy: boolean('is_proxy').notNull().default(false),
    isBot: boolean('is_bot').notNull().default(false),
    isInternal: boolean('is_internal').notNull().default(false),
    elapsedSeconds: integer('elapsed_seconds'),
    expiresAt: instant('expires_at'),
    capturedAt: instant('captured_at').notNull().defaultNow(),
  },
  (t) => [
    index('glyph_event_telemetry_expiry_idx').on(t.expiresAt),
    index('glyph_event_telemetry_owner_idx').on(t.ownerId, t.capturedAt),
  ],
);

/** One verdict per event and rule version; new rules append, never rewrite. */
export const glyphEventClassifications = pgTable(
  'glyph_event_classifications',
  {
    eventId: text('event_id')
      .notNull()
      .references(() => glyphEvents.id),
    version: integer('version').notNull(),
    classification: text('classification').notNull(),
    confidence: integer('confidence').notNull(),
    reasons: text('reasons').array().notNull(),
    duplicate: boolean('duplicate').notNull().default(false),
    classifiedAt: instant('classified_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.version] }),
    check(
      'glyph_event_classifications_kind_check',
      sql`${t.classification} IN ('LIKELY_HUMAN','LIKELY_AUTOMATED','PRIVACY_PROXY','SECURITY_SCANNER','SENDER_SELF_OPEN','UNKNOWN')`,
    ),
    check(
      'glyph_event_classifications_confidence_check',
      sql`${t.confidence} BETWEEN 0 AND 100`,
    ),
  ],
);

export const glyphPrivacySettings = pgTable(
  'glyph_privacy_settings',
  {
    ownerId: text('owner_id').primaryKey(),
    captureNetwork: boolean('capture_network').notNull().default(true),
    retentionDays: integer('retention_days').notNull().default(30),
    internalNetworks: text('internal_networks')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    internalEmails: text('internal_emails')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    updatedAt: instant('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'glyph_privacy_settings_retention_check',
      sql`${t.retentionDays} BETWEEN 1 AND 365`,
    ),
  ],
);

export const glyphTrackingOptouts = pgTable(
  'glyph_tracking_optouts',
  {
    ownerId: text('owner_id').notNull(),
    email: text('email').notNull(),
    active: boolean('active').notNull().default(true),
    updatedAt: instant('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.email] })],
);

export const glyphTrackingAccessLog = pgTable(
  'glyph_tracking_access_log',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    action: text('action').notNull(),
    subject: text('subject').notNull(),
    createdAt: instant('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('glyph_tracking_access_log_owner_idx').on(t.ownerId, t.createdAt),
  ],
);
