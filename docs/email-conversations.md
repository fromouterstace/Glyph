# Owner-scoped email conversations

## Rules

- Group only through standard `Message-ID`, `In-Reply-To`, and `References`
  headers retrieved through the authenticated owner's mailbox transport.
- A referenced message must actually exist for that owner. Two messages that
  merely mention the same missing ancestor stay separate until that ancestor
  is imported. Matching subjects, sender names, and Gmail thread IDs are never
  sufficient grouping evidence.
- References establish email relationships, not cryptographically verified
  authorship, recipient identity, or proof that a person read anything.
- Store each message, attachment, tracking link and signal under its original
  identity. Conversation grouping never moves pixel loads/clicks/replies to a
  different message or adds inferred opens.
- List one representative per conversation, newest correspondence first. A
  conversation's internal correspondence is chronological, with deterministic
  ID tie-breaking. A tracking request does not bump correspondence order.
- Search/status match any active member before conversation pagination. A
  matching older member may therefore return the latest member as the list
  representative. The individual message URL continues to open its own details.
- Archived messages stay stored but are excluded from displayed conversations.
  Drafts remain separate until actual sent-message headers establish a link.

## Data and synchronization

The additive evidence table has an owner/message composite foreign key. An
owner-specific transaction lock serializes late-parent discovery and merging,
including concurrent imports. Both forward and reverse references are checked.
Grouping keys are server-owned; no API accepts a client-supplied conversation ID.

Label imports and confirmed native sends retain headers immediately. A matched
received reply now imports its correspondence through the same owner's Gmail
transport, with tracking disabled, and still records the reply signal on the
matched original. Full reply content is fetched only after a header match and
is checked again before storage. Repeated synchronization deduplicates both the
correspondence and its reply signal.

Existing sent records with Gmail IDs are backfilled in batches of at most ten
metadata reads per Gmail sync. This is incremental, not a production backfill
performed during deployment. Missing/unavailable headers can leave a message
separate; sync failures/partial results must remain visible, not be reported as
proof of complete correspondence. Existing reply scanning remains bounded to
the latest 100 received messages in 30 days and provider read budgets. This is
not an import of every message in the entire mailbox.

API and conversation pages are bounded (50 correspondence entries per page,
maximum offset 10,000). Database grouping happens before list pagination, and
signal aggregates are fetched once per displayed page. Neither read endpoint
loads the entire owner's message bodies into application memory.

## Rollout and recovery

Schema review `0005` is additive. Apply the development expansion through the
guarded development workflow; production expansion is exclusively Replit
Publish. Review Publish's actual schema diff, including the new composite unique
key and its locking implications. The checked-in SQL uses a unique index;
Drizzle exports an equivalent unique constraint for the owner/message key.

Deploy the expansion before the new application. Existing application versions
ignore the new table. Application rollback leaves the table and unique key in
place; it must not drop them or delete message/history rows. Isolated synthetic
PostgreSQL tests are not proof of production backup restoration.

No real email sends or production mailbox reads are required for automated
verification. Live historical regrouping still needs publishing and a successful
Gmail sync on the user's production account.

Development application encountered a Drizzle dependency-ordering error: it
created the evidence table before adding the referenced composite unique key.
The tool also returned exit code zero after reporting that error. The remaining
additive key, foreign key and indexes were applied explicitly to **development**
and verified through readiness/catalog checks. Existing messages were not
truncated or deleted. Production still uses only Publish's database diff; there
is no application-startup or custom production migration.

## Verification

- `pnpm check`: database review, lint, formatting, TypeScript, required test
  discovery, 288 unit/CLI tests, 81 contracts, 94 UI tests, and 13 gate negative
  controls passed. The existing 50/100/150/200-line budgets remain enforced.
- `pnpm check:integration`: 25 database contracts, 129 service integration
  tests, and nine process/recovery tests passed.
- `pnpm check:http`: 37 tests passed, including anonymous conversation denial.
- `pnpm check:smoke`: readiness and public delivery passed; anonymous
  conversation access returned 401.
- The production web build, lazy-route asset checks, extension archive checks,
  and document/header HTTP gate passed.
- Both managed app services restarted successfully. The unsigned `/emails`
  screenshot rendered sign-in, not account data. The signed-in conversation UI
  was covered through component tests and isolated service fixtures, not a live
  signed-in browser/Gmail session.

The database burst test now fixes its clock so crossing a real fixed-window
boundary cannot create a false failure. No real Gmail send, production
regrouping, or production schema application was performed.
