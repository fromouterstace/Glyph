# Database integrity roadmap

---

Version: 1.2
Last updated: 2026-11-14  
Status: In progress — delivery support-key stage prepared; foreign-key enforcement awaits a second rollout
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

The first layer records semantics, examples, source schema and count-only
preflights for the 15 currently required PostgreSQL `CHECK` constraints.
The delivery rollout is deliberately split: stage one adds two unique support
indexes, then a later stage adds the dependent composite foreign keys. Catalog
inspection found both keys absent in production; the prior Publish failure
demonstrated unsafe FK-before-key ordering when combined in one diff.
Development and production aggregate preflights found no mismatches. Isolated
tests rehearse the future pairing constraints, but neither live database has
that enforcement yet. Publish and verify stage one's indexes before stage two.
Attachment associations, state allowlists, contact identity, deeper booking rules
and social-profile validation remain open.

## Roadmap

| Horizon                             | Initiative                                               | Why / dependency                                                                                                                                                                           | Done when                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Now**                             | Define a semantic integrity contract and test harness    | The existing schema inventory records columns and types, but does not prove every constraint’s meaning. This is the foundation for safely adding constraints.                              | Implemented locally: each current CHECK and the new delivery relationships have source, enforcement meaning, positive/negative tests, and count-only preflights. Production remains subject to Publish and post-Publish verification.                                                                                    |
| **Now**                             | Enforce delivery ownership and event/message consistency | Delivery currently has independent foreign keys; existing production rows have no detected mismatch. Support keys must precede dependent foreign keys in separate publishes. | Stage one prepared: support keys and readiness negative controls, plus isolated FK rejection rehearsals. Still open: publish and verify keys, then implement/publish both composite FKs with semantic readiness checks. Retry/deduplication behavior must remain unchanged. |
| **Now**                             | Enforce message and delivery state invariants            | Status values and timestamp relationships are mostly application rules.                                                                                                                    | Database checks reject unknown states and invalid row combinations, including sent messages without `sent_at`. State transitions remain serialized and tested in application transactions; no trigger/function dependency is introduced.                                                                                   |
| **Next**                            | Make attachment associations relational                  | Message-to-attachment links are JSON, so the database cannot enforce existence, same-owner association, active state, or generation/size rules.                                            | A relational association is the canonical source for message attachments, with same-owner foreign keys and uniqueness/order rules. Existing JSON is preserved during expansion; backfill parity and old/new reader compatibility pass before the new relation is relied on.                                                |
| **Next**                            | Canonicalize contact email identity                      | The current unique key is case-sensitive, and format/suffix consistency is not enforced by PostgreSQL.                                                                                     | Writers store a canonical address; an owner-scoped case-insensitive uniqueness boundary prevents duplicate identities. Production preflight finds no conflicting values before the index is proposed. Email parsing remains application validation, with database checks limited to stable invariants.                     |
| **Next**                            | Strengthen booking and availability invariants           | Booking JSON checks cover array size and broad state shape, but not every slot’s interval, duration, or consistency with the selected time. Weekday arrays can contain duplicates.         | Slots and available weekdays have database-enforceable relational or validated representations. Invalid intervals, duration mismatches, duplicate weekdays, and inconsistent booked results fail integration tests. Timezone identifiers and app-facing formats remain compatible.                                         |
| **Next**                            | Validate company social-link records                     | The current check limits the JSON array but does not validate each profile’s platform or URL structure.                                                                                    | Each saved profile must use an allowed platform and valid HTTPS URL, enforced by a database constraint or normalized table. Invalid entries fail both API and PostgreSQL tests.                                                                                                                                            |
| **Next**                            | Expand semantic schema/readiness verification            | Readiness currently verifies the reviewed table/column inventory and selected critical constraints, not every integrity definition.                                                        | A semantic manifest checks required keys, foreign-key columns/targets/actions, check definitions, validation state, and relevant indexes. Wrong-definition controls—not just missing-name controls—fail. Public readiness stays generic and exposes no catalog detail.                                                     |
| **Later — separate security track** | Prepare tenant isolation with RLS                        | RLS is disabled on all 17 tables; owner isolation currently depends on application predicates. RLS changes are unsafe until trusted owner context and a restricted runtime role are ready. | Every table has tested owner policies and FORCE behavior; restricted credentials and background/public capabilities are verified; cross-owner reads and writes fail in real restricted-role tests. Production activation has independent administrative evidence. This is not inferred from the integrity work or Publish. |

“Now,” “Next,” and “Later” indicate sequence, not calendar commitments. No
dates or effort estimates are assigned because capacity and release windows have
not been established.

## Required delivery order

1. **Specify before changing schema.** Record each invariant and its current
   application enforcement. Keep owner identity derived from trusted server
   context, never from a client-supplied field.
2. **Extend the database-plan gate safely.** The current SQL review gate does
   not allow arbitrary `ALTER TABLE ... ADD CONSTRAINT`. Add only narrowly
   parsed, explicitly reviewed additive constraint forms, with malformed,
   destructive, wrong-target, and multi-statement negative controls. Do not add
   a force flag or general SQL escape hatch.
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
  unvalidated, targets the wrong columns/table, or has the wrong delete action.
  Delivery owner/message and message/event pairing must be checked in that
  relationship, not just as independent references.
- Smoke and HTTP checks must confirm database readiness remains generic and
  does not disclose constraint names, customer rows, or query details.
- The full quality and release checks must pass before publication. A green
  schema lint or isolated test is not proof of production state.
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
- No customer data, production schema, credentials, or application code was
  changed to create this roadmap.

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
| 1.2     | 2026-11-14 | Staged delivery support keys before dependent foreign keys.   |
