# Publish constraint repair — approval package

**Status: stage one applied to development under explicit chat authorization;
stage two remains deferred.**

On 2026-11-15 the user explicitly instructed proceeding without independent
verification of the two accounts. This is a one-time development exception,
not two verified signatures. Review 0019 pins the exact stage-one payload;
the approval manifest records its actual scope and application state.
Production changes still require the normal Publish review/validation flow.

### Verified stage-one outcome

- Development retained all 11 messages and three attachments, with no
  association or booking rows removed. Both adopted index identities were
  unchanged, and both parent UNIQUE constraints are validated/nondeferrable.
- The recomputed 13-statement Publish diff contains neither dependent attachment
  FKs nor nested `CHECK (CHECK (...))`. It still replaces the two production
  standalone indexes with explicit UNIQUE constraints, so locks and the actual
  Publish validation/review remain relevant.
- Read-only production preflights returned zero violations for the five pending
  CHECKs using existing columns and zero duplicate parent owner keys. The new
  nullable Library category column does not yet exist there; its NULL
  compatibility is covered by isolated tests, not a nonexistent-column query.
- The full quality gate, PostgreSQL integrity/readiness checks, five migration
  rehearsals and 220 service integration tests passed. After restarting the API,
  health and readiness both returned HTTP 200.

Retry the normal Publish flow for stage one. If it offers to truncate existing
tables while adding uniqueness, **do not select deletion**; choose adding the
constraint as-is. The existing keys and read-only checks found no duplicate
owner pairs. Stage two must still wait for production prerequisite verification
and its separate authorization.

Approval to **prepare** this package is not approval to remove constraints.
Neither development's public schema nor production was changed by the original
preparation or rehearsals. The subsequently authorized stage-one transaction has
now changed development only. Test SQL runs only in guarded disposable schemas.

## Confirmed failure

The supplied failed migration and a recomputed Publish diff dropped the valid
`glyph_attachments_owner_id_unique` and `glyph_messages_owner_id_unique` indexes
before adding composite attachment foreign keys. Read-only catalog inspection
confirmed both indexes exist and are valid in development and production.

The introspector mistakes indexes referenced by FKs for indexes owned by
primary/unique constraints: its `pg_constraint.conindid` join does not restrict
constraint type. Development has the new attachment FKs; production does not.
This difference hides the development indexes from the generated schema.

Simply converting indexes to UNIQUE constraints in one publish is insufficient:
the installed generator emits dependent FKs before newly added UNIQUE constraints.
A minimal generated migration reproduces PostgreSQL error `42830`.

Independently, PostgreSQL deparses the booking predicate as `CHECK (CASE … END)`.
The introspector's wrapper removal expects double parentheses, leaving a nested
`CHECK (CHECK (...))` in the generated diff. The proposed explicit boolean
`(CASE … END) IS TRUE` round-trips without that invalid wrapper.

## Exact proposed operations

Payload paths and SHA-256 digests are pinned in [approval.json](approval.json).
Any payload edit invalidates the proposed approval scope. These are review
artifacts, not automatically executed migrations. The safety gate rejects
unversioned use and permits only the exact stage-one payload in review 0019.
Stage two is not admitted by that exception.

| Stage | Development-only operation | Rows and protection |
| --- | --- | --- |
| 1 | Temporarily defer the two `glyph_message_attachments` owner FKs. | Keeps the table and every association; temporarily removes database-enforced parent/owner references. |
| 1 | Adopt each existing ownership index with `ADD CONSTRAINT … UNIQUE USING INDEX`. | Preserves index identity, uniqueness, columns, messages and attachments. No index rebuild is requested in development. |
| 1 | Add and validate the corrected booking CHECK before replacing its old name. | Preserves all booking rows; the transaction rolls back if validation or a lock budget fails. |
| 2 | Restore both attachment owner FKs with validation. | Fails atomically if any retained association is inconsistent; never deletes or silently repairs rows. |

The scripts set five-second lock and thirty-second statement budgets. They are
deliberately not idempotent: stale state or a repeated stage must stop for
inspection, not skip preconditions. They contain no row UPDATE/DELETE, table or
column DROP, TRUNCATE, CASCADE, runtime hook or production connection.

The first Publish may **drop and recreate the two supporting indexes as UNIQUE
constraints** in its generated production diff. That is not the same physical
operation as development's index adoption. It can lock tables, needs separate
review under the deletion-protection policy, and must be rehearsed on the
platform's disposable production fork. Do not describe it as lock-free.

## Required approvals

The following is the default policy, with the one-time stage-one development
exception described above. Do not fabricate signatures or extend that exception.

Follow [the two-person policy](../../database-deletion-protection.md). Both named
approvers must authorize each protected operation's exact target and digest.
Evidence must identify two distinct verified identities, an expiration and
single use; the package intentionally contains no claimed signatures.

The application does **not** implement that approval workflow. This JSON file,
a chat acknowledgment, successful tests, or access to an owner credential must
not be treated as verified two-person authorization. Use an authorized
administrative review process; do not add an arbitrary-SQL endpoint or bypass.

The actual future Publish diff is a separate payload: review and bind its digest
after it is recomputed. Approval for these development scripts does not authorize
unexpected production statements or schema/data replacement.

## Matching stage-one source and readiness changes

The applied development transaction is paired with these source/readiness
changes; applying the SQL alone is not sufficient:

1. In the attachment and message Drizzle definitions, replace the two matching
   `uniqueIndex(...).on(ownerId,id)` declarations with explicit
   `unique(...).on(ownerId,id)` constraints, retaining their names.
2. In the message-attachment definition, defer **only** its two composite FKs.
   Retain its columns, primary key, position check, active-position index and all
   data. Keep application owner checks and compatibility reads/dual writes.
3. Wrap the full booking semantics CASE in `(...) IS TRUE`, matching the draft.
4. Extend semantic readiness/inventory to verify both UNIQUE constraints by
   table, ordered columns, validated/immediate enforcement and backing-index
   validity. Mark the two attachment FKs as **pending**, not enforced, in this
   intermediate stage. Re-pin the corrected booking expression after rehearsal.
   Do not globally relax readiness, ignore unknown drift, or hard-code `ready`.
5. Append a new immutable schema review with exact source/shape/SQL hashes and a
   narrowly reviewed operation-specific policy extension. Do not edit existing
   reviews, add a force flag, or broadly allow DROP/RENAME statements.
6. Apply and catalog-verify only the authorized development transaction. Existing
   source and readiness currently describe the final FK-enforced shape; applying
   the draft alone would make them inconsistent.

## Publish 1 and mandatory stop

- Recheck live catalog preconditions, owner consistency, candidate booking
  checks, and row counts. Earlier observations are not authorization or current
  recovery evidence.
- Review recovery/checkpoint coverage and restore-rehearsal evidence required by
  [database safety](../../database-safety.md). Seven-day PITR alone does not prove
  successful restoration; do not invent a backup or perform a live restore.
- Recompute the actual diff. Reject nested CHECKs, unexpected drops/renames,
  missing UNIQUE constraints, or any dependent attachment FK in this stage.
- Run release checks, current JSON/relational compatibility and send/upload
  regressions, then let the user publish. Never run these SQL files in production.
- Verify production read-only: both named UNIQUE constraints exist, are validated
  and immediate, cover exactly `(owner_id,id)`, and have valid/ready backing
  indexes; the corrected booking CHECK and Library column/check exist; app
  readiness and private upload/download smoke succeed.
- **Stop before stage 2 until those prerequisites are verified.** During this
  stage, parent/owner isolation for attachment associations remains
  application-enforced. Defer optional association backfills and do not claim
  full database referential protection.

## Publish 2 and closeout

After fresh authorization for stage 2 and zero-violation preflights:

1. Restore the two FKs in source, readiness and a subsequent immutable review.
2. Apply the reviewed development transaction and verify both FKs are validated
   and reference the expected UNIQUE-backed column pairs.
3. Recompute the actual diff: it should add dependent FKs using already-published
   keys, with no supporting-index removal/recreation. Stop on any other change.
4. Run the release/compatibility gates, then let the user publish.
5. Verify production read-only: FK ownership/column pairs, validation and actions,
   preserved row counts, readiness, private Library upload/download and ordinary
   message attachment behavior. Probe write rejection only on a disposable fork,
   not through writes to the production read replica.
6. Recompute the remaining diff to detect residual index churn. Only close the
   incident after production evidence is recorded.

## Rehearsal evidence and limits

The regression suite is included in `pnpm check:integration` and uses the
existing isolated PostgreSQL fixture guard:

- Reproduces the generator's one-shot FK-before-UNIQUE failure.
- Executes these exact two development drafts, changing only their search path
  to a unique test schema; verifies retained message/attachment associations,
  unchanged supporting-index identities and restored cross-owner rejection.
- Reconstructs the old invalid CHECK and observes syntax error `42601`; the
  corrected catalog expression parses and accepts a valid 30-minute offer while
  rejecting a duration mismatch.
- Replays stage 1 against the wrong state, verifies it fails, rolls back and
  retains the restored FKs.

These are **isolated development rehearsals**, not a restored production clone,
approval verification, a guarantee of Publish's future diff, or successful
production recovery. The platform must still validate each actual Publish
payload on its disposable production fork.
