import { createHash } from 'node:crypto';

export const digest = (value) =>
  createHash('sha256').update(value).digest('hex');

// Deliberately conservative: this is a blocker, not a PostgreSQL parser.
// Unsupported SQL needs a separately reviewed policy change, not an override.
const reviewedStateChecks = new Set([
  "alter table glyph_messages add constraint glyph_messages_status_check check (status in ('draft','sending','uncertain','sent','failed'))",
  "alter table glyph_messages add constraint glyph_messages_sent_at_check check (status <> 'sent' or sent_at is not null)",
  "alter table glyph_deliveries add constraint glyph_deliveries_status_check check (status in ('pending','sending','sent','uncertain','suppressed'))",
  "alter table glyph_deliveries add constraint glyph_deliveries_sent_gmail_id_check check (status <> 'sent' or gmail_id is not null)",
]);

const reviewedContactChecks = new Set([
  'alter table "glyph_contacts" add constraint "glyph_contacts_email_canonical_check" check (email = lower(btrim(email)) and length(email) <= 254 and email ~ \'^[^[:space:]@<>]+@[^[:space:]@<>]+[.][^[:space:]@<>]+$\')',
  'alter table "glyph_contacts" add constraint "glyph_contacts_email_suffix_check" check (email_suffix = lower(btrim(email_suffix)) and length(email_suffix) <= 253 and email_suffix = split_part(email, \'@\', 2))',
]);

const reviewedHashPinnedPlans = new Map([
  [20, 'd36d493dd9e6116e108dac97b36f3f4c48a63cea86e497c0ce66fa8a58989fa5'],
  [19, '16257c72a6a32d34f911e1bdd4b0aff60afcbed5396df0f5be68580842475af3'],
  [18, '04e2aab15ad28f1f7675ae3837c956b62c84624c721a7039903d20043ee11f89'],
  [16, 'ed300ef07d7e1f515c25ce1edbf4409679c7d7ed8adb2d01ce3da1fa5934a397'],
  [17, '192c18a61c68da0bc1941beb1a0f76958d91375e6ea173fb7a384a00f7ed1c96'],
]);

export function assertSafePlan(sql, version) {
  if (!sql.trim()) throw new Error('Schema plan must not be empty.');
  if (
    reviewedHashPinnedPlans.has(version) &&
    digest(sql) === reviewedHashPinnedPlans.get(version)
  )
    return;
  if (/\/\*|--|\$\$|\\/.test(sql))
    throw new Error('Comments, dollar quoting and escapes are not allowed.');
  for (const statement of sql.split(';').filter((part) => part.trim())) {
    if (isReviewedCheck(statement, version)) continue;
    // Expand-only preference columns. Never admit expression defaults, existing
    // column changes or arbitrary ALTER SQL.
    const identifier = '(?:"[a-z_][a-z0-9_]*"|[a-z_][a-z0-9_]*)';
    const additiveColumn = new RegExp(
      `^\\s*ALTER TABLE ${identifier} ADD COLUMN ${identifier} (?:text|jsonb|timestamp with time zone|boolean(?: DEFAULT (?:true|false)(?: NOT NULL)?)?)\\s*$`,
      'i',
    );
    if (additiveColumn.test(statement)) continue;
    // ON DELETE CASCADE on a new FK preserves existing message-delete semantics;
    // it is not an instruction to cascade a schema contraction.
    const checked = statement.replace(/\bON DELETE CASCADE\b/gi, '');
    if (
      /\b(drop|truncate|delete|update|rename|cascade|execute|call|do|copy|grant|revoke|alter|insert|select|as)\b/i.test(
        checked,
      )
    )
      throw new Error('Destructive, data-changing or unsupported SQL blocked.');
    if (!/^\s*CREATE\s+(TABLE|(?:UNIQUE\s+)?INDEX)\s/i.test(statement))
      throw new Error(
        'Only reviewed additive CREATE TABLE/INDEX or safe ADD COLUMN plans allowed.',
      );
  }
}

function isReviewedCheck(statement, version) {
  const normalized = statement.trim().replace(/\s+/g, ' ').toLowerCase();
  return (
    (version === 12 && reviewedStateChecks.has(normalized)) ||
    (version === 15 && reviewedContactChecks.has(normalized))
  );
}

function assertRepairAuthorization(record) {
  if (
    record.version === 19 &&
    (record.phase !== 'repair-publish-prerequisites' ||
      record.authorization?.kind !== 'explicit-user-development-exception' ||
      record.authorization.target !== 'development/public' ||
      record.authorization.independentlyVerifiedAccountApprovals !== false ||
      record.authorization.payloadSha256 !== reviewedHashPinnedPlans.get(19) ||
      record.planSha256 !== reviewedHashPinnedPlans.get(19))
  )
    throw new Error(
      'Stage-one repair authorization does not match the review.',
    );
}

function reviewPhases(version) {
  const phases = ['expand'];
  if (version === 1) phases.push('baseline');
  if (version === 6) phases.push('normalize-unpublished');
  if (version === 19) phases.push('repair-publish-prerequisites');
  return phases;
}

export function assertReview(record, previousVersion) {
  assertRepairAuthorization(record);
  if (
    record.version !== previousVersion + 1 ||
    !reviewPhases(record.version).includes(record.phase) ||
    !record.reason?.trim() ||
    !record.compatibility?.trim() ||
    !record.recovery?.trim() ||
    !record.schema ||
    Object.keys(record.schema).length === 0
  )
    throw new Error(
      'Invalid versioned schema review or missing safety evidence.',
    );
}

export function assertSchemaInventory(expected, actual) {
  if (
    JSON.stringify(Object.entries(expected).sort()) !==
    JSON.stringify(Object.entries(actual).sort())
  )
    throw new Error(
      'Schema drift: append a reviewed version; never edit history.',
    );
}

export function assertDevelopmentTarget(env, args) {
  if (
    env.NODE_ENV === 'production' ||
    env.GLYPH_DATABASE_TARGET !== 'development' ||
    args.length
  )
    throw new Error(
      'Dev push requires GLYPH_DATABASE_TARGET=development, no force flags, and a verified development connection. Production uses Publish only.',
    );
}

export function assertNoSchemaExecution(text) {
  if (
    /\b(?:drizzle-kit\s+(?:push|migrate)|prisma\s+(?:db\s+push|migrate)|push-force|(?:CREATE|ALTER|DROP|TRUNCATE)\s+(?:TABLE|SCHEMA|DATABASE|INDEX|TYPE))\b/i.test(
      text,
    )
  )
    throw new Error('Schema execution is forbidden in runtime/deploy paths.');
}

export function assertImmutable(old, current) {
  if (!old.equals(current))
    throw new Error('Existing schema review history must be immutable.');
}

export function assertExpandOnly(previous, next) {
  for (const [table, columns] of Object.entries(previous)) {
    for (const [column, type] of Object.entries(columns)) {
      if (next[table]?.[column] !== type)
        throw new Error('Removal, rename, type or nullability change blocked.');
    }
  }
}

// One explicitly approved normalization of a table absent from production.
// This does not authorize DROP SQL, other removals, or future contractions.
export function assertReviewedShapeTransition(previous, next, record) {
  const before = structuredClone(previous);
  if (record.version === 6 && record.phase === 'normalize-unpublished') {
    assertOwnershipNormalization(before, next);
    delete before.glyph_message_threads.owner_id;
  }
  assertExpandOnly(before, next);
}

function assertOwnershipNormalization(before, next) {
  if (
    before.glyph_message_threads?.owner_id !== 'text!' ||
    next.glyph_message_threads?.owner_id !== undefined ||
    next.glyph_message_threads?.message_id !== 'text!' ||
    next.glyph_messages?.owner_id !== 'text!' ||
    next.glyph_messages?.id !== 'text!'
  )
    throw new Error(
      'Unpublished ownership normalization does not match review.',
    );
}

export function assertShape(expected, actual) {
  const normalize = (tables) =>
    Object.fromEntries(
      Object.entries(tables)
        .sort()
        .map(([name, columns]) => [name, Object.entries(columns).sort()]),
    );
  if (JSON.stringify(normalize(expected)) !== JSON.stringify(normalize(actual)))
    throw new Error(
      'Reviewed database shape does not match actual schema exports.',
    );
}
