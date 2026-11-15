# Database integrity roadmap

---

Version: 1.7
Last updated: 2026-11-15
Status: In progress — booking invariants are applied in development; production Publish and verification remain separate
Audience: Engineering  
Team assumption: Solo or small team  
Owner: Engineering driver (to assign)  
Approver: Product owner (to assign)

---

## Goal

Make important Glyph data relationships and row invariants enforceable by
PostgreSQL, then make schema drift and regressions fail the normal quality and
release gates. Keep valid application behavior, retained data, and the
development-to-production separation intact.

The latest audit found no sampled violations in development or production.
That is a point-in-time result, not proof that future writes will remain valid.
Production data must be rechecked before each constraint or backfill is
proposed.

## Current implementation state

The semantic contract now covers 25 PostgreSQL `CHECK` constraints, including
message/delivery status allowlists and the relationships between sent states and
their confirmation fields, plus canonical contact email and suffix rules. The two unique delivery support indexes, the
attachment `(owner_id,id)` support index, and new state checks are
readiness-verified in development. All three prerequisite support keys have now
been confirmed in production after Publish. No production attachment table,
foreign key or backfill has been applied.

The attachment association table is now an additive schema expansion applied to
development through the guarded push. Development readiness and isolated
integrity/composer tests pass. It has
same-owner composite foreign keys, nonnegative positions, unique active ordering,
and retained retired links. Web draft create/edit dual-write JSON and relational
rows transactionally. JSON remains authoritative for reads and sends while
compatibility is observed. A manual one-message-at-a-time backfill helper checks
owner, active/finalized generation, and exact metadata before idempotent
reconciliation; it is not wired to startup or a production route. Contact
identity checks are applied in development; production Publish and read-only
verification remain pending. Booking checks are now applied in development:
weekday arrays reject repeats; every offered slot must be a canonical UTC
interval with the requested duration; booked start/end values must match an
offered slot. API validation also requires 15-minute duration increments and
chronological, non-overlapping choices. Six production offers passed
read-only preflight; production still requires Publish and catalog verification.
Company social-profile platform/host validation is now enforced in development;
production Publish and catalog verification remain pending.
Readiness now has manifests for all 18 primary keys, 30 secondary indexes, seven
active foreign keys and 26 CHECKs, including the Library category rule.
**Staged repair correction (2026-11-15):** two attachment owner FKs are now
explicitly pending, leaving seven active FK contracts. Stage one has been applied
to development under the user's narrow chat authorization: explicit parent
UNIQUE constraints replace standalone owner indexes and the booking predicate
round-trips without a nested CHECK. Publish these prerequisites and verify their
production catalog before separately authorizing/restoring stage-two FKs.
Application owner validation and the relation's ordering/check rules remain.
See the [repair record](approvals/publish-constraint-repair/README.md).
Isolated catalog-inventory and wrong-definition
tests guard their semantics. Production activation still requires Publish;
the current production catalog lacks the attachment relation and several recent
CHECKs. No production schema or data was changed during this verification work.

## Roadmap

| Horizon                             | Initiative                                               | Why / dependency                                                                                                                                                                           | Done when                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Now**                             | Define a semantic integrity contract and test harness    | The existing schema inventory records columns and types, but does not prove every constraint’s meaning. This is the foundation for safely adding constraints.                              | Implemented locally: all 25 current CHECKs and active/pending relationships have source, enforcement meaning, positive/negative tests, and count-only preflights. Production remains subject to Publish and post-Publish verification.                                                                                     |
| **Now**                             | Enforce delivery ownership and event/message consistency | Delivery currently has independent foreign keys; existing production rows have no detected mismatch. Support keys must precede dependent foreign keys in separate publishes.               | Support keys are present in development and confirmed in production; isolated FK rejection rehearsals pass. Still open: implement and publish both composite FKs with semantic readiness checks. Retry/deduplication behavior must remain unchanged.                                                                       |
| **Now**                             | Enforce message and delivery state invariants            | Status values and timestamp relationships are mostly application rules.                                                                                                                    | Development checks reject unknown message/delivery states, sent messages without `sent_at`, and sent alert deliveries without a Gmail confirmation ID. Readiness has missing/weakened-constraint controls. Production remains pending Publish; application transactions still own state transitions.                       |
| **Now**                             | Make attachment associations relational                  | JSON alone cannot enforce message/file existence, same-owner association, or active attachment ordering.                                                                                   | Development relation, ordering/check rules, dual-writes and JSON compatibility are applied. Parent UNIQUE prerequisites are staged first; the two same-owner FKs remain pending and are tested only in isolated stage-two rehearsals. Publish and verify prerequisites before restoring FKs; production backfill needs separate authorization. |
| **Now**                             | Canonicalize contact email identity                      | The existing owner/email unique key is case-sensitive unless stored addresses are canonical; format and suffix consistency also need a database boundary.                                | Development checks require trimmed lowercase email and suffix, basic email shape, and suffix/domain equality. Together with the existing owner-scoped unique index, canonical storage prevents case-only duplicates. Six production contacts passed aggregate preflight; Publish and production verification remain pending. |
| **Now**                              | Strengthen booking and availability invariants           | Booking JSON checks previously covered array size and broad state shape only; weekday arrays could contain duplicates.                                                                   | Development now rejects duplicate weekdays, malformed UTC slot intervals, wrong durations, and booked times not offered in the link. API tests also reject unordered or overlapping choices and unsupported durations. Existing timezone and API formats remain compatible. Production Publish and verification remain pending. |
| **Next**                            | Validate company social-link records                     | The original array-size check did not validate each profile’s platform or URL structure.                                                                                                   | Development now rejects malformed entries, unsupported platforms, wrong HTTPS hosts and root-only URLs in PostgreSQL tests. The API continues enforcing URL length and one profile per platform. Production Publish and catalog verification remain pending.                                                                   |
| **Next**                            | Expand semantic schema/readiness verification            | The previous probe checked the table/column inventory and selected critical definitions only.                                                                                              | Implemented in development: manifests cover all declared CHECKs, primary keys, secondary indexes and active foreign keys; isolated catalog coverage and weakened-definition tests fail closed. Public readiness stays generic. Publish and production verification remain pending; RLS and application invariants are separate. |
| **Later — separate security track** | Prepare tenant isolation with RLS                        | RLS is disabled on all 17 tables; owner isolation currently depends on application predicates. RLS changes are unsafe until trusted owner context and a restricted runtime role are ready. | Every table has tested owner policies and FORCE behavior; restricted credentials and background/public capabilities are verified; cross-owner reads and writes fail in real restricted-role tests. Production activation has independent administrative evidence. This is not inferred from the integrity work or Publish. |

“Now,” “Next,” and “Later” indicate sequence, not calendar commitments. No
dates or effort estimates are assigned because capacity and release windows have
not been established.

## Required delivery order

1. **Specify before changing schema.** Record each invariant and its current
   application enforcement. Keep owner identity derived from trusted server
   context, never from a client-supplied field.
2. **Extend the database-plan gate safely.** The SQL review gate permits only the
   exact version-12 message/delivery checks, version-15 contact checks, and the
   hash-pinned version-16 calendar and version-17 company-profile plans. Arbitrary
   `ALTER TABLE ... ADD CONSTRAINT` remains blocked. Keep malformed, destructive,
   wrong-target and altered-plan negative controls. Do not add a force flag or
   general SQL escape hatch.
3. **Prove current-data compatibility.** Run aggregate-only production
   preflights for duplicates, orphans, invalid states, and malformed values.
   Record counts and conclusions, not message contents, addresses, tokens, or
   secrets. Any remediation/backfill must be separately designed, bounded,
   idempotent, and rehearsed against an isolated production clone.
4. **Expand and dual-write.** Add compatible structures and constraints in
   development. Preserve existing data and old readers. Never use DROP,
   TRUNCATE, table replacement, or destructive shortcuts.
5. **Test behavior and failure modes.** Use isolated PostgreSQL integration
   tests to prove valid writes succeed and invalid writes fail. Test concurrent
   inserts, retries, owner boundaries, and partial failures where relevant.
6. **Verify the production proposal.** Review the actual Publish diff and all
   rename prompts. Publish is the only production schema application path.
   After publication, use read-only catalog and aggregate checks to confirm the
   intended constraints and data invariants.
7. **Observe before any contract.** Compare old/new representations and
   application behavior over an explicit observation window. Do not remove a
   legacy column or relationship as part of this roadmap without the required
   explicit approvals and a separate reviewed change.

## Test and release gates

- `pnpm check:database` must verify the immutable schema-review history, source
  inventory, shape transitions, and narrowly allowed SQL plans.
- `pnpm check:integration` must include PostgreSQL positive and negative tests
  for every new constraint, with temporary isolated schemas only.
- Readiness tests must fail closed when a required constraint is absent,
  unvalidated, targets the wrong columns/table, or has the wrong delete/update
  action. Delivery owner/message and message/event pairing must be checked in
  that relationship, not just as independent references.
- The message and attachment `(owner_id,id)` support keys are prerequisite
  indexes and have been confirmed in production. This does not mean the new
  relationship table or FKs are published; verify the actual Publish diff and
  production catalogs after the operator publishes.
- JSON remains the read/send source of truth during compatibility. The manual
  backfill helper handles one message per transaction, verifies retained active
  finalized attachment metadata, and never deletes association rows. Do not
  run a production backfill without a separate bounded operational plan and
  authorization.
- Smoke and HTTP checks must confirm database readiness remains generic and
  does not disclose constraint names, customer rows, or query details.
- The full quality and release checks must pass before publication. A green
  schema lint or isolated test is not proof of production state.
- Review the actual development push diff before running it. A non-force push
  can still propose unrelated drops or changes; stop rather than accept any
  statement outside the versioned review. The contact checks were applied only
  from their exact reviewed additive plan after the broad diff failed and the
  development catalog was checked.
- After Publish, independently verify production catalog semantics and
  aggregate invariants. Do not claim completion before those checks pass.

## Safety boundaries and non-goals

- This document proposes work; it does not authorize schema or data changes.
- Managed production schema changes go through Replit Publish only. No direct
  production DDL, startup migration, deployment-time DDL, or custom production
  migration runner.
- Preserve the database policy: normal updates are allowed; deletion and
  destructive schema changes are blocked. Exceptions require both designated
  approvers. This roadmap does not create an approval workflow.
- Do not enable RLS before the separate owner-context and restricted-credential
  prerequisites are met and tested.
- Do not claim zero regression probability, complete data correctness, backup
  recoverability, or production enforcement based on local tests alone.
- The contact checks were added only to the development schema. No production
  data or schema was changed; production remains Publish-only.

## Success measures

- Each listed high- and medium-priority invariant has a database-level boundary
  where feasible, with application validation retained as defense in depth.
- The test suite proves both valid behavior and rejection of invalid records.
- Schema/readiness checks detect semantic drift rather than only missing names.
- Development and production aggregate preflights report no unexplained
  violations before and after each rollout stage.
- Owner isolation and RLS remain separately reported until production
  activation is independently verified.

## Changelog

| Version | Date       | Change                                                         |
| ------- | ---------- | -------------------------------------------------------------- |
| 1.0     | 2026-11-14 | Initial engineering roadmap from the database integrity audit. |
| 1.1     | 2026-11-14 | Recorded the semantic-check contract and open boundaries.      |
| 1.2     | 2026-11-14 | Staged delivery support keys before dependent foreign keys.    |
| 1.3     | 2026-11-14 | Added message and alert-delivery state invariants.             |
| 1.4     | 2026-11-14 | Prepared the attachment owner key before relational links.     |
| 1.5     | 2026-11-14 | Added relational attachment links and compatibility coverage.  |
| 1.6     | 2026-11-14 | Added canonical contact identity checks and verification gates. |
| 1.7     | 2026-11-15 | Added booking and availability invariants.                     |
| 1.8     | 2026-11-15 | Added company social-profile database validation.              |
| 1.9     | 2026-11-15 | Expanded semantic key, index and reference readiness verification. |
