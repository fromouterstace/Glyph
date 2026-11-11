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
  Ordinary drafts remain separate until actual sent-message headers establish a
  link. Explicit reply drafts inherit verified parent references and appear in
  that conversation as unsent drafts; this does not create a Sent event.

## Web composer replies

- Each confirmed message offers Reply and Reply all. The server loads the
  original through the same owner's Gmail transport before creating a new draft.
- Received replies honor Reply-To, otherwise From. Follow-ups to sent messages
  use the original To recipients. Reply all adds visible To/Cc participants,
  excluding the connected mailbox and duplicates. Bcc is never copied.
- Reply bodies start empty with no inherited attachments or tracking tokens.
  The existing rich editor, uploads, save/reopen, preview-origin restrictions,
  recipient review and send confirmation remain in use.
- The reply subject is preserved on both client and server for Gmail threading.
  Existing conversation metadata persists the verified reference chain; no new
  schema or production DDL is needed.
- Before claiming a send, resolve the original's owner-scoped Gmail thread ID.
  MIME carries In-Reply-To and References, and the Gmail send payload carries
  threadId. A missing parent or unavailable/mismatched metadata fails unsent,
  rather than silently sending an unrelated message. Uncertain sends retain
  their context and are never automatically resent.
- Unit, component and isolated HTTP/database service tests cover recipients,
  Bcc privacy, MIME injection, draft persistence, subject locking, threading,
  owner isolation, provider failure, and duplicate-send prevention. The smoke
  gate and its negative control reject anonymous reply-draft creation.
- A signed-in browser check with synthetic API fixtures exercised Reply all,
  bold formatting, save/navigation/reopen, recipient retention and the locked
  subject at desktop and 390px mobile width. All send attempts were blocked;
  none occurred. This proves the UI journey, not real Gmail delivery. Isolated
  service tests exercise the actual Express/database/MIME flow with a mocked
  owner-bound Gmail transport. Verify real Gmail threading after publishing
  only with explicit authorization to send to controlled test inboxes.

## Data and synchronization

The evidence table references the message's existing primary key and has no
duplicated owner field. Ownership is derived from the referenced message in
every read and write. Updates to a conversation are restricted to message IDs
owned by the authenticated user, even if a different owner has a colliding
conversation key. An owner-specific transaction lock serializes late-parent
discovery and merging, including concurrent imports. Both forward and reverse
references are checked. Grouping keys are server-owned; no API accepts a
client-supplied conversation ID.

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

Schema review `0005` captured the original expansion. Review `0006` records an
approved normalization of the **unpublished, empty development** conversation
table. The new table references the existing message primary key; no new
composite parent unique key is needed. This deliberately narrow exception does
not authorize a production contraction, deletion, or general schema shrinkage.
Production expansion remains exclusively Replit Publish. Inspect the actual
Publish diff rather than assuming the reviewed SQL controls its execution order.

Deploy the expansion before the new application. Existing application versions
ignore the new table. Application rollback leaves the table in place; it must
not drop it or delete message/history rows. Isolated synthetic
PostgreSQL tests are not proof of production backup restoration.

No real email sends or production mailbox reads are required for automated
verification. Live historical regrouping still needs publishing and a successful
Gmail sync on the user's production account.

The original development expansion exposed a Drizzle dependency-ordering
failure: it added a composite foreign key before the referenced unique key.
The tool also returned exit code zero after reporting the error. Publish
validation reproduced the same failure against a disposable production fork.
The normalization removes that dependency. The change to **development only**
replaced the empty conversation table's foreign key, removed its duplicated
owner column and the unused composite message key, and verified that message
counts did not change (11 development messages). Production has no conversation
table or composite message key, so the regenerated Publish diff only adds
the normalized table with a foreign key to the existing primary key. It does
not drop or truncate data-bearing structures. The existing delivery uniqueness
rename still prompts for a choice: add as-is, never remove rows. Production
still uses only Publish's database diff; there is no application-startup or
custom production migration.

The regenerated `CREATE TABLE` and `ADD CONSTRAINT` statements succeeded in
a rollback-only development rehearsal whose parent table had existing rows and
only the primary key, matching the dependency that failed in Publish validation.
That focused rehearsal does not establish that the entire Publish operation
will succeed on its production fork. A fresh Publish validation is required.

## Verification

- `pnpm check`: database review, lint, formatting, TypeScript, required test
  discovery, 289 unit/CLI tests, 81 contracts, 94 UI tests, and 13 gate negative
  controls passed. The existing 50/100/150/200-line budgets remain enforced.
- `pnpm check:integration`: 25 database contracts, 131 service integration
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

The database burst test fixes its clock so crossing a real fixed-window
boundary cannot create a false failure. The checks above were rerun after
normalization; the current development API restarted cleanly and its readiness
smoke passed. No real Gmail send, production regrouping, or production schema
application was performed.
