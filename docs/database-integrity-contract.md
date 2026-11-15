# Database semantic integrity contract

This is the maintained contract for the database checks currently required by
Glyph readiness. It complements the
[integrity roadmap](database-integrity-roadmap.md); it does not authorize or
perform schema changes.

## Source of truth

`artifacts/api-server/src/lib/database-integrity-contract.ts` declares all 15
currently required PostgreSQL `CHECK` constraints. Each entry records its
enforcement owner, table, constraint name, rule, owning Drizzle schema file,
reviewed catalog-expression form(s), a valid and invalid example, and a
count-only preflight query.

The readiness probe compares `pg_get_expr` against the reviewed expression
forms, as well as checking that the constraint exists on the expected table and
is validated. A same-named constraint with weaker logic fails readiness. The
weekday and booking-duration checks allow the two catalog forms observed in
development and production; those variants are explicit, not inferred.

## Verification gates

- `pnpm check` runs the unit contract test. It checks every declared check has
  unique identity, a schema source, positive/negative examples, and a
  read-only aggregate preflight.
- `pnpm check:integration` runs isolated PostgreSQL probes. For each declared
  check, a valid row is accepted and an invalid row is rejected by that exact
  constraint. The preflight query is executed against the isolated fixture.
- Readiness integration coverage replaces one check with a same-named weaker
  rule and requires a generic `not_ready` result. The test restores the original
  constraint before proceeding.
- All integration writes are confined to disposable schemas. This work does
  not alter development or production tables or data.

To change a check definition, update its schema source, reviewed contract entry,
positive/negative PostgreSQL cases, schema review, and any production
preflight/rehearsal record together. Do not automatically accept a new
catalog-expression variant; review its meaning first. The expression comparison
is a reviewed drift detector, not a general SQL equivalence prover.

## Boundaries not represented as database checks yet

The following roadmap items remain outside this 15-check contract and remain
application-enforced or structurally incomplete. Their present preflight
requirements are recorded in the [roadmap](database-integrity-roadmap.md):

- Delivery ownership and the relationship between its event and message.
- Attachment-reference existence, ownership, active state and metadata matching.
- Message and delivery state allowlists and timestamp consistency.
- Case-insensitive contact identity and email/suffix consistency.
- Slot interval and duration semantics, offered-slot membership, and duplicate
  availability weekdays.
- The platform and URL structure of each company social profile.
- Database-enforced tenant isolation. RLS remains a separate security rollout.

Passing this contract is not proof that these other invariants are enforced, that
production has the same schema, or that production backup restoration and
least-privilege credentials have been verified. Production remains read-only
outside the supported Publish flow.
