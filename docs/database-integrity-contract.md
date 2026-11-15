# Database semantic integrity contract

This is the maintained contract for semantic database checks and references
required by Glyph readiness. It complements the
[integrity roadmap](database-integrity-roadmap.md); it does not authorize or
perform schema changes.

## Source of truth

`artifacts/api-server/src/lib/database-integrity-contract.ts` declares all 27
currently required PostgreSQL `CHECK` constraints, 18 primary keys, 30 secondary
indexes, seven active foreign keys, and four pending composite references
(two delivery and two attachment relationships).
Check/reference entries record enforcement meaning, behavior cases and count-only
preflights; key/index entries declare ordered columns and index semantics.

The readiness probe compares `pg_get_expr` against the reviewed expression
forms, as well as checking that the constraint exists on the expected table and
is validated. A same-named constraint with weaker logic fails readiness. The
long fixed-slot booking and company social-link expressions are pinned by the
MD5 of their normalized catalog expressions; SQL drift changes the pin and
fails readiness until reviewed. Booking semantics accept exactly two reviewed
fingerprints: source `BETWEEN` grouping and its Publish-deparsed/reparsed
associative `AND` grouping. The full expressions were compared; no other terms
or rules differ. Company social links retain their single reviewed fingerprint.
This is a code-only compatibility allowance, not permission to alter or drop
either database's constraints. No global parenthesis removal or generic
fingerprint bypass is permitted. The weekday and booking-duration checks allow
the two catalog forms observed in development and production; those variants
are explicit, not inferred.

## Semantic key, index and relationship coverage

Readiness compares primary-key columns, immediate enforcement, and valid/ready
backing indexes. Secondary-index checks compare ordered key columns, exact
uniqueness, access method (B-tree or GIN), absence of expression/include columns,
and the reviewed partial predicate where applicable. Foreign-key checks compare
local and target column order, target table/schema, delete/update actions,
validation, match type and deferral behavior. Generated key/index/reference
names are diagnostic labels rather than semantic identity.

The isolated-schema inventory test compares the complete generated catalog with
the manifest, including every CHECK, primary key, secondary index and foreign key.
An added schema definition cannot silently remain outside that manifest. Pending
delivery composite foreign keys remain rehearsals, not runtime requirements.
Runtime readiness permits additional objects and does not scan application rows.

Wrong-definition controls replace same-named primary keys, uniqueness columns,
partial predicates and foreign targets/actions. Readiness must fail and recover
after restoration. Public readiness remains a generic `ready` / `not_ready`
response with no catalog or account information.

This is a reviewed structural drift detector, not a proof of every integrity
property. Column types/defaults/nullability, custom collations/operator classes,
index sort/null-order options, RLS, triggers, application transitions and backup
recovery are not all verified by the runtime manifest.

## Canonical contact identity

The `glyph_contacts_owner_email_idx` unique index remains owner-scoped. Two
validated checks make its case-sensitive email key canonical:

- `glyph_contacts_email_canonical_check` requires a trimmed lowercase address,
  caps it at 254 characters, and rejects malformed basic address shapes.
- `glyph_contacts_email_suffix_check` requires a trimmed lowercase suffix that
  exactly matches the address domain and caps it at 253 characters.

Because every accepted stored address is lowercase and trimmed, the existing
`(owner_id,email)` unique key also blocks case-only duplicates without replacing
the index or rewriting contact rows. Gmail label import already normalizes email
and suffix before insert. Application validation remains in place.

The checks and their readiness semantics are applied in development. A
read-only production preflight on 2026-11-14 found six contacts and no
noncanonical, malformed, suffix-mismatched or duplicate owner-scoped identities.
Production still requires Publish and a separate read-only catalog verification.

## Calendar weekday and booking invariants

Two version-16 constraints are applied in development:

- `glyph_calendar_days_unique_check` limits every supported weekday to one
  occurrence in the existing integer array. The API continues to validate the
  same rule before saving.
- `glyph_calendar_booking_slots_semantics_check` requires each one-to-five offer
  slot to contain string timestamps in the canonical UTC ISO format, with an
  interval exactly equal to `duration_minutes`. A booked result must match an
  offered start and end, with the same duration.

The booking input validator also requires supported 15-minute increments and
chronological, non-overlapping options. It normalizes accepted offsets to the
same UTC JSON representation already used by existing offers. These checks do
not alter time-zone identifiers or the API-facing `{ start, end }` shape.

Read-only aggregate preflight found no duplicate weekdays or invalid booking
arrays, intervals, durations, or selected results in development or production.
Development had no offers; production had six. The additive checks were applied
and validated in development only. Production remains unchanged until Publish
and a separate read-only catalog/readiness verification.

## Company social-profile invariants

Version 17 adds `glyph_companies_social_links_semantics_check` in development.
Each JSON array entry must be an object with string `platform` and `url` fields;
the platform must be LinkedIn, X, Facebook, Instagram or YouTube, and the URL
must use that platform's own HTTPS host with a non-root path. The existing
array check still caps the list at five. The API additionally normalizes URLs,
limits them to 500 characters, and allows at most one link per platform.

Read-only preflight found no invalid rows: development had no saved company
profiles and production had two valid rows. The new check is additive and keeps
the existing JSON/API representation. Development is the only environment
changed; production remains subject to Publish and catalog verification.

## Library cohort values

Schema review 20 adds nullable `glyph_attachments.library_cohort` without
rewriting or reclassifying existing attachments. It preserves the existing
`library_category` values (`foundational` and `sales`); the four named cohorts
are stored separately and remain broad sales assets in the category field.
`glyph_attachments_library_cohort_check` allows only `inbound_copy`,
`outbound_copy`, `sequitor_copy`, `other`, or legacy/non-cohort `NULL`. API
validation and list filtering use the same fixed set. The versioned SQL plan is
hash-pinned so this additive constraint does not weaken the general migration
lint restrictions.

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

Unique `(owner_id,id)` on messages and `(message_id,id)` on events are present in
development; all three support indexes have now been confirmed in production
after the user's Publish. The delivery composite foreign keys remain pending;
existing single-column cascade references are unchanged. Isolated delivery
rehearsals prove the proposed constraints reject mismatched ownership and
event/message pairs, not that production enforces them.

## Attachment associations

`glyph_message_attachments` now stores owner, message, attachment, order, and
retirement state. Its two proposed composite foreign keys reference the matching
owner and ID in `glyph_messages` and `glyph_attachments`. During the staged
[Publish repair](approvals/publish-constraint-repair/README.md), these references
are **not active**: stage one introduces explicit parent UNIQUE constraints,
and stage two must wait for production prerequisite verification and separate
authorization. Application owner checks remain mandatory. Isolated stage-two
rehearsals validate the intended `NO ACTION` relationships. The active
position index prevents two live files occupying the same order slot, and a
check rejects negative positions. The production support keys required by these
references existed as standalone indexes, but explicit parent UNIQUE constraints
must be published first. The new table and later references still require their
separate Publish stages and read-only verification.

Web draft create/edit now dual-write JSON and relational associations in the
same owner-scoped transaction. JSON remains authoritative for the API shape,
legacy readers and Gmail send path. Removed associations are soft-retired, not
deleted; reattaching reuses the retained row. The manual backfill helper handles
one message per transaction, validates owner, active/finalized state and exact
stored metadata, and is idempotent. It is not called at startup or exposed as an
HTTP endpoint. Database constraints cannot verify object-storage generation,
active state, or byte size; these remain application checks before attachment
and send.

Readiness verifies the association primary key, nonnegative-position check,
active partial unique-index predicate, and explicit validated, nondeferrable parent
UNIQUE constraints. The two owner-FK contracts are marked awaiting publication,
not claimed as active readiness requirements. Stage two must reactivate their
exact validated column/target and `NO ACTION` checks alongside the schema source.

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
- The complete generated constraint/index inventory must match the maintained
  manifests. Adding an index or relationship without its contract fails this
  integration gate; generated names may differ when their semantics match.
- Readiness integration coverage replaces one check with a same-named weaker
  rule, removes the attachment partial index, and
  substitutes wrong-column/predicate or nonunique support indexes. Each case
  must return generic
  `not_ready`; the test restores the original definition before proceeding.
- The booking readiness regression exercises both the source-generated and
  Publish-deparsed/reparsed expressions against PostgreSQL, rejects an invalid
  interval, rejects an unvalidated constraint and a weaker same-named rule, and
  verifies recovery plus retention of a pre-existing booking row. The unit
  manifest test pins the complete fingerprint allowlist so no third form is
  accepted silently. The 50/100/150/200 test-layer line budgets still apply.
- All integration writes are confined to disposable schemas. Development schema
  push is separate from isolated tests; production changes remain Publish-only.
  Current tests do not run a production backfill.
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
- Attachment active state, pinned object generation and exact byte integrity
  remain application-enforced; relational rows establish database existence and
  owner pairing only.
- Message/delivery state-transition history and delivery timestamps beyond the
  sent-state confirmation rules above.
- Production enforcement of canonical contact identity remains pending Publish
  and read-only verification.
- Slot interval and duration semantics, offered-slot membership, and duplicate
  availability weekdays.
- Production enforcement of supported company social-profile platforms and
  matching HTTPS hosts remains pending Publish and read-only verification.
- Database-enforced tenant isolation. RLS remains a separate security rollout.

Passing this contract is not proof that these other invariants are enforced, that
production has the same schema, or that production backup restoration and
least-privilege credentials have been verified. Production remains read-only
outside the supported Publish flow.
