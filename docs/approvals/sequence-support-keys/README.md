# Sequences contact support keys — review package

**Status: preparation only. Neither stage is authorized or applied.**

The SQL payloads and current-source digests are pinned in
[the approval manifest](approval.json). Matching application/source changes are
specified below, not applied; the manifest explicitly records that they are
not yet prepared as an executable patch. This is not an execution-ready unlock.

The user chose **Stage support keys first** and **Keep current hosting**.
There are no independently verified approvals for either SQL draft. The previous
repair's one-time exception does not authorize this operation. Follow
[database deletion protection](../../database-deletion-protection.md).

## Evidence and reason

Read-only catalog checks on 2026-11-17 found:

- Both environments have a valid, ready standalone unique index
  `glyph_contacts_owner_email_idx` on `(owner_id,email)`, but no corresponding
  owner/contact-ID UNIQUE constraint.
- Development's new `glyph_sequence_enrollments_contact_fk` references that
  email index. Production has neither Sequences enrollment nor attempt tables.
- Development has **zero enrollments and zero attempts**. This is a dated
  observation, not permission to assume future tables are empty.
- The recomputed actual Publish diff includes `DROP INDEX
"glyph_contacts_owner_email_idx"` immediately before adding its dependent FK,
  despite reporting `hasStructuralDataLoss: false` and no warnings.
- The existing production `glyph_read_access` table is retained in the diff.

The [catalog guidance](../../../.agents/memory/database-catalog-semantics.md)
records why referenced standalone indexes can be omitted by introspection.
Do not approve the current destructive diff.

## Chosen staged design

Keep the current contact-email uniqueness index untouched. Add a distinct,
explicit UNIQUE support constraint on contact `(owner_id,id)`. Store the selected
contact's stable ID in enrollment `contact_id`, retaining `contact_email` and
`contact_name` as the originally authorized send snapshots.

This avoids replacing the existing email index or creating another equivalent
email index that PostgreSQL might choose again as the FK target. A later contact
email edit must not break a historical enrollment reference or silently change
the authorized email destination.

### Stage one — prerequisite key and compatible application

After separate scoped approval, the
[development-only draft](stage-1-development.sql) will:

1. Lock the two named development tables under bounded timeouts.
2. Abort if any enrollment exists. No delete, truncation, guessed association or
   silent backfill is allowed.
3. Add `glyph_contacts_owner_id_unique UNIQUE(owner_id,id)`.
4. Add non-null enrollment `contact_id` while enrollment is empty.
5. Remove **only the new development email-based contact FK**. The email
   uniqueness index, contact PK, sequence-owner FK, attempt-owner FKs and all
   rows remain. The FK is replaced in stage two, not permanently abandoned.

The SQL cannot be applied alone. Its separately reviewed source changes must:

- Add `unique('glyph_contacts_owner_id_unique').on(t.ownerId,t.id)` to
  `lib/db/src/schema/glyph-contacts.ts`; keep existing indexes and checks.
- Add `contactId: text('contact_id').notNull()` in
  `lib/db/src/schema/glyph-sequences.ts`; temporarily omit only the old contact
  FK. Do not change the other owner-bound FKs or copy snapshots.
- Persist `contactId: c.id` from the existing authenticated owner-scoped contact
  lookup in `artifacts/api-server/src/lib/sequence-enrollment.ts`. Never accept a
  client-supplied owner or infer the ID from an unscoped email lookup.
- Add the column to the exact readiness inventory. Register the explicit
  support constraint, and mark only the replacement contact-ID reference as
  awaiting support-key publication; preserve every unrelated readiness check.
- Add a new immutable schema review, with current source/plan digests and shape.
  Do not edit existing review 0021, reuse the old repair exception or introduce
  a generic protected-DDL allowlist.
- Update isolated fixtures, enrollment tests and mandatory discovery for the
  new stored ID and temporary rollout state. Verify old uniqueness, API
  isolation, snapshot behavior and healthy readiness.

Recheck actual development/production catalogs and regenerate the real Publish
diff after approved development application. It must retain contact-email
uniqueness and `glyph_read_access`, add the prerequisite UNIQUE, and **not**
include the new contact FK yet. Other existing Sequences FKs remain eligible
because their support keys already exist or are inline in new CREATE TABLEs.

Production changes occur **only through normal Publish review and validation**.
Do not reorder or execute generated production SQL manually. Verify the
validated UNIQUE's exact columns and backing-index semantics using read-only
production queries after that Publish, before preparing stage two for execution.

### Stage two — restore the stronger contact relationship

After the prerequisite has been verified in production and this separate stage
has its required authorization:

1. Preflight every enrollment `contact_id` against `(owner_id,id)`.
2. Apply the [second development-only draft](stage-2-development.sql) with
   matching schema/readiness changes. PostgreSQL validates all existing rows.
3. Mark that one reference active. Require healthy readiness and tests rejecting
   both an orphan and a cross-owner contact ID.
4. Inspect the newly generated Publish diff. It should add the contact FK to
   the **already published explicit UNIQUE**, not drop any supporting index.
5. Publish normally and verify the production FK and its support key read-only.

The drafts are non-idempotent and fail closed on unexpected state. A failure
inside a draft transaction requires ROLLBACK; never continue after an error.
Revalidate source and SQL digests and obtain fresh approvals after any edit.
Rollback is not permission to delete tables, columns, enrollments or messages.

## Hosting and acceptance

No hosting changes are authorized. Keep current Autoscale hosting. The worker
automatically processes due work while the API is awake and on startup, but
cannot guarantee unattended timing while the server sleeps. This limitation
remains open; do not describe it as solved or introduce a personal Agent routine.

No real acceptance email has been sent. The designated mailbox pair remains
restricted to controlled acceptance after safe schema rollout and verified
owner-bound sender access. Never send from Preview or substitute an account.

## Validation and limits

`scripts/sequence-support-keys.integration.test.mjs` consumes the exact drafts
only inside a guarded disposable schema. It checks retained contact rows and
index identity, nonempty-table refusal, restored cross-owner/orphan rejection,
contact-email snapshot independence, replay failure, digest pins, and generated
two-stage model migrations that preserve the existing email index.

These are rehearsal results, not approval verification, an actual future
Publish diff or proof of production application. No startup/deployment DDL,
production migration script, role change or database copy is introduced.
