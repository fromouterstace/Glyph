# Database semantic integrity contract

This is the maintained contract for semantic database checks and references
required by Glyph readiness. It complements the
[integrity roadmap](database-integrity-roadmap.md); it does not authorize or
perform schema changes.

## Source of truth

`artifacts/api-server/src/lib/database-integrity-contract.ts` declares all 19
currently required PostgreSQL `CHECK` constraints and the **pending** composite
delivery references. Each entry records its enforcement owner, table, constraint
name, rule, owning Drizzle schema file, reviewed catalog definition, positive and
negative cases, and a count-only preflight query.

The readiness probe compares `pg_get_expr` against the reviewed expression
forms, as well as checking that the constraint exists on the expected table and
is validated. A same-named constraint with weaker logic fails readiness. The
weekday and booking-duration checks allow the two catalog forms observed in
development and production; those variants are explicit, not inferred.

## Delivery ownership and event association

The pending delivery relationship contracts specify:

- `glyph_deliveries_owner_message_fk`: `glyph_deliveries(owner_id,message_id)` to reference
  `glyph_messages(owner_id,id)`, preventing a delivery from claiming another
  owner's message.
- `glyph_deliveries_message_event_fk`: `glyph_deliveries(message_id,event_id)` to reference
  `glyph_events(message_id,id)`, preventing a delivery from pointing to a real
  event belonging to a different message.

Neither composite reference is active in the application schema yet. Catalog
inspection found the support keys absent in production and present in
development. The previous Publish failure demonstrated that dependent foreign
keys can be generated before their unique keys.

Stage one therefore adds unique `(owner_id,id)` on messages and `(message_id,id)`
on events. The ID primary keys already guarantee these pairs are unique.
Readiness requires valid, ready, nonpartial unique indexes on those exact column
pairs. Independent message/delivery state checks are also present in the current
development schema; neither depends on those indexes. Existing single-column
cascade references remain unchanged. Publish and verify both support indexes
before introducing the composite foreign keys into the source or development
database in stage two. Stage two must add semantic readiness checks for the
composite FK columns, targets, validation state, delete/update actions and
deferral behavior.

## Attachment associations

The current attachment references remain JSON in `glyph_messages.attachments`.
Development now has a unique `(owner_id,id)` attachment support index, and
readiness checks its valid, ready, nonpartial unique-key semantics. This key is a
prerequisite for a future same-owner attachment foreign key; it does not make the
current JSON relationship relational. Production still requires Publish and
read-only verification of this key before any dependent foreign key is added.

The aggregate preflight found one development reference and three production
references. All matched an existing, active, finalized attachment owned by the
message owner, with matching size, name and content type. There were no malformed
or duplicate references. No relation table, application writer change, or
backfill has been added; the JSON remains authoritative. The next expansion must
add owner-scoped foreign keys to both `glyph_messages(owner_id,id)` and
`glyph_attachments(owner_id,id)`, uniqueness for one attachment per message and
one row per position, and preserve JSON-compatible readers until bounded,
idempotent backfill parity is proven. Active-state and pinned-generation
validation remain application-enforced unless a separately reviewed database
mechanism can enforce them without weakening retained-file behavior.

## Message and alert-delivery states

Message rows allow `draft`, `sending`, `uncertain`, `sent` and `failed`.
`sent` requires `sent_at`; other states may have no send timestamp. Alert
deliveries allow `pending`, `sending`, `sent`, `uncertain` and `suppressed`;
`sent` requires a Gmail message ID. These checks protect row shape, not transition
history. The application continues to serialize claims, confirmation, retries
and uncertain-send reconciliation in transactions; no trigger or function was
added.

Development and production aggregate checks found no unknown message or delivery
states, no sent messages missing `sent_at`, and no sent alert deliveries missing a
Gmail ID. Development currently has no delivery rows; production has 10 sent
delivery rows, all with a Gmail ID. These observations do not mean the new
constraints are active in production.

Read-only aggregate preflights found no owner mismatch, event/message mismatch,
or orphaned delivery rows in development or production at review time. The
production check covered 10 delivery rows. This is a point-in-time result; the
production schema is still changed only by Publish.

## Verification gates

- `pnpm check` runs the unit contract test. It checks every declared check has
  unique identity, a schema source, positive/negative examples, and a
  read-only aggregate preflight.
- `pnpm check:integration` runs isolated PostgreSQL probes. For each declared
  check, a valid row is accepted and an invalid row is rejected by that exact
  constraint. The preflight query is executed against the isolated fixture.
- Readiness integration coverage replaces one check with a same-named weaker
  rule, removes required delivery and attachment support keys, and substitutes
  wrong-column or nonunique support indexes. Each case must return generic
  `not_ready`; the test restores the original definition before proceeding.
- All integration writes are confined to disposable schemas. This work does
  not write development or production application rows. The two delivery
  support indexes, attachment support key and new state checks were applied to
  development through the guarded push. Production changes remain Publish-only.
- Composite relationship rejection tests are explicitly labeled rehearsals:
  they add stage-two foreign keys only inside a disposable, rolled-back fixture.
  Passing them is not evidence that either real database enforces the pairing.

To change a check definition, update its schema source, reviewed contract entry,
positive/negative PostgreSQL cases, schema review, and any production
preflight/rehearsal record together. Do not automatically accept a new
catalog-expression variant; review its meaning first. The expression comparison
is a reviewed drift detector, not a general SQL equivalence prover.

## Boundaries not represented as database checks yet

The following roadmap items remain outside the check and delivery-reference
contracts and remain application-enforced or structurally incomplete. Their present preflight
requirements are recorded in the [roadmap](database-integrity-roadmap.md):

- Delivery ownership and event/message association remain application-enforced
  until stage two is published and independently verified.
- Attachment-reference existence, ownership, active state and metadata matching.
  The attachment `(owner_id,id)` support key is only a future-FK prerequisite;
  the JSON references are not yet relational.
- Message/delivery state-transition history and delivery timestamps beyond the
  sent-state confirmation rules above.
- Case-insensitive contact identity and email/suffix consistency.
- Slot interval and duration semantics, offered-slot membership, and duplicate
  availability weekdays.
- The platform and URL structure of each company social profile.
- Database-enforced tenant isolation. RLS remains a separate security rollout.

Passing this contract is not proof that these other invariants are enforced, that
production has the same schema, or that production backup restoration and
least-privilege credentials have been verified. Production remains read-only
outside the supported Publish flow.
