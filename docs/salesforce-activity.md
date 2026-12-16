# Salesforce activity, sequence personalization and copy safeguards

## Native connection and explicit consent

Use Replit's native Salesforce API connector. Never accept Salesforce tokens,
instance URLs, SOQL or arbitrary export targets from a browser.
The connector is application-wide, so enabling and read-only verification require
Glyph administrator access. Each administrator opts in only their own message
activity in Settings. Connecting the integration alone does not opt anyone in.
Status and disabling remain available to the owner after administrator removal
or a provider outage. Shared business-record visibility does not authorize export.

### Salesforce My Domain and transport audit

The intended Salesforce API origin is
**`https://connect-flow-3312.my.salesforce.com`** and the expected organization
is **`00Diw000005Qdyv`**. Salesforce may return the equivalent 18-character
form; Glyph compares the case-sensitive 15-character prefix. These identify the intended target;
they are not credentials and must not be treated as secrets.
Configure the managed Salesforce connection's `instance_url` to this My Domain,
not an infrastructure-dependent instance such as `https://na24.salesforce.com`.
Glyph does not own this connection setting: adding an app secret or changing the
connectors SDK's `baseUrl` does not configure Salesforce's destination. The SDK
`baseUrl` identifies the connector proxy itself.

All application Salesforce traffic passes through
`artifacts/api-server/src/lib/salesforce-provider.ts`, using relative `/services/`
paths and the managed connection's OAuth authorization. The transport rejects
absolute URLs (including My Domain URLs), protocol-relative URLs, fragments,
backslashes and normalized path escapes before quota checks or provider I/O.
This preserves the connection's configured host across pagination and every
HTTP method; it does not itself prove that the connection setting is correct.

Audited consumers of this boundary:

| Feature                                                                | Provider callers                                                                         |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Connection identity and activity permissions                           | `salesforceIdentity`, `verifySalesforceAccess`                                           |
| Lead/Opportunity mirror and company data                               | `salesforce-crm-provider.ts`, `salesforce-company-data.ts`                               |
| Email activity lookup and Contacted updates                            | `salesforce-lead-email.ts`, `salesforce-lead-status.ts`                                  |
| Activity delivery and recipient/opportunity matching                   | `findSalesforceTargets`, `createSalesforceActivity`                                      |
| Field discovery and personalization                                    | `salesforce-fields.ts`, `salesforce-field-metadata.ts`                                   |
| Lead search, selection, individual draft intake/review and send guards | `salesforce-leads.ts` and its enrollment/individual-sequence callers                     |
| CSV repair Salesforce lookups                                          | `csv-repair-salesforce.ts`                                                               |
| Report discovery and Lead/Contact membership                           | `salesforce-reports.ts`, `salesforce-report-results.ts`, `salesforce-report-contacts.ts` |
| Calendar booking conversion                                            | `salesforce-lead-conversion.ts`, called by `calendar-salesforce-conversions.ts`          |

No Salesforce instance host or direct Salesforce fetch was found in the shipped
frontend or these callers. Existing mirror rows, organization IDs, record IDs,
enrollments and reports do not need rewriting for a domain change.

After changing the managed connection, verify a read-only identity request and
the expected organization before resuming work. A connector status of healthy
is not proof of successful API access. An HTTP 403 alone cannot distinguish a
quota hold, an authorization restriction or a connection configuration error;
inspect the provider error before recommending reauthorization. Never retry
uncertain writes or bypass shared quota holds to test a domain change.

### Test, gate and smoke audit after My Domain reconnect

The Salesforce regression stack has distinct evidence boundaries:

| Layer                       | Enforcement and coverage                                                                                                                                                              | Remaining limit                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| UI suites                   | Reviewed CRM, settings, Lead picker, report enrollment, field insertion, copy preview, CSV repair and individual approval suites                                                      | Simulated DOM/provider data; real Clerk sign-in is a separate live acceptance boundary              |
| Isolated browser journey    | The maintained Salesforce report browser suite renders the actual sequence detail page, selects report recipients, reviews copy, enrolls, reloads and rejects changed membership      | Disposable PostgreSQL, test-only Clerk boundary and mocked providers; no live provider or mail send |
| Service suites              | Isolated PostgreSQL and mocked provider edges cover mirrors, identity fencing, report membership, eligibility, snapshots, status changes, conversion, activity claims and quota holds | Do not verify the live connector's destination or Salesforce automation                             |
| Installed SDK               | `salesforce-connector-sdk.integration.test.mjs` exercises the installed SDK with fake identity and intercepted fetch                                                                  | Does not exercise the remote Replit proxy or refresh a real Salesforce grant                        |
| HTTP contracts              | Private route discovery requires denial for anonymous, invalid bearer and forged owner requests, including GET/HEAD and writes                                                        | Denial is not proof of authenticated success                                                        |
| Runtime/published smoke     | Salesforce directories, settings, Leads, reports, recipients and field discovery must deny unauthenticated and forged reads; manual mirror sync must deny writes                      | Intentionally does not authenticate to Salesforce or spend live quota                               |
| Discovery and release gates | The bidirectional suite registry rejects missing/excluded service suites; `check:integration` executes them; `check:all` also requires fresh compiled runtime checks                  | Discovery alone is not execution; a fast `pnpm build` is not complete release acceptance            |
| Live read-only acceptance   | Explicitly enabled connection check requires userinfo, organization `00Diw000005Qdyv` and an HTTPS REST URL on `connect-flow-3312.my.salesforce.com`                              | Point-in-time evidence, not write permission or real Clerk browser sign-in                          |

The audit closed missing public-smoke report/metadata probes and missing
installed-SDK and redirect-wrapped-403 regression cases. A recognized Replit
proxy redirect rejection is now `connection_redirected`, with My Domain and
reconnect guidance in settings verification, Lead/report selection, field reads
and individual review. Genuine permissions failures remain `access_denied`;
daily quota failures retain durable holds. No redirect is followed and no write
is replayed, since the proxy warns that the provider may already have acted.

#### Explicit live connection acceptance

`pnpm check:salesforce:live` reports `not_run` and exits nonzero unless
`GLYPH_SALESFORCE_LIVE_CHECK=1` is explicitly configured. With opt-in, it performs
one read-only userinfo request through the same managed connector and durable
quota controls as the app. It reports only `verified`, `failed`, `deferred` or
`not_run`, a bounded reason, and timestamps; it never logs identity payloads or
customer records. Only a verified single check exits 0; disabled, failed and
deferred checks exit nonzero. Use the JSON status to distinguish those outcomes;
package-manager wrappers may normalize nonzero exit codes.

For a dedicated, single-instance hourly monitor, pass `--watch`:
`pnpm check:salesforce:live --watch`. Its checker admits at most one request per
hour and honors longer quota cooldowns. This is **per running process**, not a
fleet-wide persisted monitor: do not run overlapping schedulers, and note that
restarting or invoking a new CLI process resets its hourly admission timer.
Provider quota holds remain database-backed across restarts. At most 24 identity
requests per uninterrupted day are added by one monitor. No monitor or
credential setting is automatically enabled by adding this command.

Real Clerk sign-in, real Salesforce report access and live write permission
remain separate acceptance boundaries. Never add real activity creation,
conversion, enrollment or email to scheduled smoke.

## Selecting Salesforce Leads for sequences

An editable, active sequence offers **Add contacts or leads → Add Salesforce
leads**. Glyph administrators can search the native connection by name, email or
company, page through bounded results, and select up to 50 Leads. Search covers
all unconverted Leads accessible to the connection, not just the first
50 or the currently displayed page. Search filters run in Salesforce before
keyset pagination; each page contains at most 25 results, with no total browsing
cap. The 50-Lead maximum applies only to one enrollment batch.
Browsing works in Preview without enabling Salesforce activity exports or requiring Task-create
permission. It never writes to Salesforce.

The enrollment request accepts only a sequence ID, the displayed organization ID,
bounded syntactically valid Lead IDs and explicit permission confirmation. It
does not accept names, email addresses or company details supplied by the browser.
Refetch every selected Lead and verify the connection identity around the read.
Missing, converted, email-opted-out or invalid-address Leads fail the entire batch.
Recheck administrator access after provider reads. Reject foreign/inactive
sequences and Preview enrollment. Shared sequence visibility never permits sending.

Resolve Gmail ownership and Salesforce reads **before** opening the import
transaction. Within one owner-bound transaction, preserve existing contacts by
canonical email, insert only selected new contacts' names and addresses, and reuse
normal sequence enrollment safeguards and step snapshots. Duplicate emails enroll
once. Any enrollment failure rolls back newly imported contacts. No email sends
in the enrollment request; existing production scheduling, tracking and reply-stop
behavior apply. Refresh history after an uncertain network result before retrying.

The confirmation explains both automatic sending and that imported contact details
become visible to other signed-in Glyph users under the shared-record policy.
Search data and selections are account-scoped; selection/confirmation resets on
sequence, signed-in account or Salesforce organization changes. Search errors and
permission-check failures must not permit stale enrollment.

This sequence-enrollment path is selected-Lead intake, not continuous CRM
synchronization. The separate automatic Lead and Opportunity mirror is governed
by the [Salesforce CRM sync contract](salesforce-crm-sync.md). Salesforce opt-out
and conversion state are checked at enrollment, not automatically synchronized
afterward by this path. It does not create Salesforce records, change stages,
enable activity exports or import the whole CRM. Only contact names and email
addresses are imported into Contacts; Salesforce personalization values are
retained in each recipient's owner-bound sequence-copy snapshot, not used to
overwrite Contacts or exposed in shared sequence details.

### Personalized sequence copy

Subjects, plain-text bodies and formatted bodies support `{{First name}}`,
`{{Last name}}`, `{{Full name}}`, `{{COMPANY}}` and `{{Email}}`.
Capitalization, spaces, underscores and hyphens are ignored in field names;
Salesforce API names such as `{{FirstName}}` also work. `{{Name}}`,
`{{Company name}}` and `{{Email address}}` are aliases.
**Insert field** discovers all standard/custom Lead fields exposed by Salesforce
metadata and inserts canonical placeholders such as `{{Lead.Title}}` or
`{{Lead.Your_Field__c}}` into the selected subject/body position. A bare API field
name also works. There is no five-field whitelist or field-search result cap.
Interpolation inside link destinations/HTML attributes is not supported.

### Configurable blank-field fallbacks

In **Insert field**, configure **If the field is blank** before selecting the
primary field. Choose **Alternate text**, or **Another Salesforce field** with
an optional suffix. The default **None** keeps the existing required-field rule.
For example, choose Company with the suffix ` Team` (including its leading
space), then insert First Name:

```text
Hey {{Lead.FirstName ?? Lead.Company + " Team"}},
```

A Lead with FirstName "Ada" gets "Hey Ada,"; a Lead with blank FirstName and
Company "Acme" gets "Hey Acme Team,". Literal alternate text is also supported:
`{{Lead.FirstName ?? "there"}}`. These are bounded field expressions, not code:
one fallback only, JSON-quoted text/suffixes, and no arbitrary evaluation.
Null, absent, empty and whitespace-only values are blank; zero and false are
real values. A suffix is never emitted by itself when the fallback field is
blank. If neither configured field has a usable value, enrollment still fails
explicitly rather than sending incomplete copy.

Salesforce read permission does not establish that a field is appropriate to
email. The sender must verify the selected fields, recipients and rendered copy
before enrolling Leads into an automatically sending sequence.

Saved-copy preview and enrollment use the same renderer and read both referenced
fields, including custom fields, with current Salesforce permissions. An unknown
or inaccessible fallback field is rejected even if the primary has a value.
Enrollment freezes the fully resolved copy; dispatch rejects unresolved tokens,
including tokens with literal fallbacks, instead of recomputing authorized copy.

Web compose uses the same fallback choices against its one chosen record,
fetching both fields together and inserting literal editable text. It never
changes recipients or inserts a suffix on its own. Changing the Salesforce
object resets its active fallback choice; pending reads lock the configuration.

Save sequence edits, open **Add Salesforce leads**, and choose a Lead under
**Preview personalized copy**. **Preview saved copy** rereads that Lead and
renders all saved steps without Gmail, importing contacts, scheduling email or
writing to Salesforce. This read-only preview works in development. It is
administrator-only and sequence-owner-only, with trusted-origin and connection
identity checks.

At enrollment, use the freshly verified Salesforce values even if an existing
Glyph Contact has a different preserved name. Resolve every step for every
recipient before committing any imports or enrollments. Missing required
values, unknown/malformed placeholders, unsafe header values, expanded length
overflows and duplicate addresses with conflicting personalized copy fail the
entire batch. Do not guess company from an email domain or silently replace
missing values with empty text. Normal Contacts can supply names and email;
company placeholders require the Salesforce enrollment picker.

HTML substitutions affect text nodes only, preserve rich formatting (including
placeholders split across inline spans), and escape Salesforce values. Store
rendered copies at enrollment, so later Salesforce or template edits do not
rewrite authorized emails. Legacy snapshots still containing unresolved fields
are paused before message creation and require review, never silently sent.

### Salesforce fields in web compose

Web compose also has **Insert field**, with a subject/body target and caret-aware
insertion. Choose any queryable Salesforce object, then search/page its readable
records and choose one source record. The source stays shared between subject
and body for the compose session, separate from To/Cc/Bcc. Each picked value is
inserted as literal, editable draft text, not a token or a new recipient. All
recipients see the same chosen-record values. Changing the source affects future
insertions only; already inserted copy remains unchanged. Draft reloads retain
the actual inserted copy without requiring a later Salesforce read. Replies
retain their subject. Calendar availability insertion remains separate.

Metadata and values are restricted to existing Glyph administrators and the
connected Salesforce account's permissions. Object/field names must match fresh
metadata, never browser-supplied query expressions. Record reads pin organization
and integration-user identity; malformed, inaccessible or missing fields fail
explicitly. Numbers, booleans (including zero/false), dates and structured values
have text representations. Multiline fields retain body line breaks. Null or
empty values insert nothing and show an explanation; Salesforce markup remains
literal text, never executable HTML. Saving/sending waits for a pending value
read, and closing/changing the picker invalidates stale read results.

Sequence preview/enrollment refetches only the referenced dynamic fields along
with the same Lead eligibility read, before any owner-bound SQL transaction.
Changing the sequence while those values are fetched aborts enrollment rather
than mixing old field reads with new copy. The normal per-recipient snapshot,
atomic import rollback, tracking and reply-stop protections still apply.

Regression gates include `scripts/test-sequence-personalization.mjs` (in the
100% critical-function coverage inventory), the Salesforce/sequence service
suites, and `artifacts/glyph/tests/salesforce-copy-preview.test.tsx`.
Provider mocks verify actual submitted MIME, per-recipient copy and retained
tracking without sending real emails.

Required picker and isolated-service suites protect these boundaries, and private
smoke checks reject anonymous and forged Salesforce Lead reads. Fixtures must
never send real email or create Salesforce Tasks.

Preview never activates or automatically forwards activity. Connection verification
reads identity and Task metadata only; it creates no Salesforce records.
The published worker polls while its server runs. Current hosting does not guarantee
execution while asleep; queued eligible events are retained without a 24-hour cutoff.

## Convert a Lead after a meeting is booked

When a recipient confirms a public Calendar booking, Glyph queues a Salesforce
Lead conversion in the same database transaction as the booking record. The
meeting remains booked even if Salesforce is temporarily unavailable. A durable
worker retries provider failures; it runs only for a Glyph administrator's
booking link and the pinned Salesforce organization/integration user.

Match the booker's normalized email to exactly one Salesforce Lead. No match is
recorded as `no_match`; multiple Leads with that email are held as `ambiguous`.
Neither case creates a Salesforce record. An already converted Lead is not
converted again. For one unconverted Lead, use Salesforce's standard
`convertLead` action with an active converted Lead status, create an Opportunity,
and suppress Salesforce notification email. The Opportunity name is the Lead's
Company (or full name) followed by ` - Meeting`; Salesforce applies the
organization's default Opportunity stage.

The Lead's Salesforce converted state is the idempotency marker. After uncertain
provider responses, reconcile the Lead before retrying; never issue a second
conversion while its state is unknown. Keep guest identity encrypted in the
durable queue and erase it after a terminal result. Do not convert based on
opens, clicks, sequence enrollment, planned meetings, or a calendar event that
was not confirmed through the public booking flow.

Regression coverage mocks the native connector and verifies exact matching,
ambiguous/no-match handling, converted-Lead replay, lost-response recovery,
connection changes, and disabled Salesforce email notification. It must never
convert a real Salesforce Lead during tests.

## Matching and all linked opportunities

Match the stored message recipient email to an existing Contact or unconverted Lead.
Zero matches produces an explicit unmatched result. Multiple matches across either
object are blocked rather than guessed. Converted leads are excluded; their matching
Contact is used. Activity export does not create Leads/Contacts or change their
stages. The separate, narrowly scoped automatic Lead status update is defined
in the [Salesforce CRM sync contract](salesforce-crm-sync.md); it must not be
broadened into a consequence of enrollment, a draft, or an engagement pixel.

A Lead gets a completed Task with `WhoId` and no `WhatId`. For a Contact, collect
every OpportunityContactRole and direct Opportunity.ContactId relationship, including
closed opportunities, paginate fully, and deduplicate Opportunity IDs before any
writes. Create one Task per distinct linked Opportunity with both Contact `WhoId`
and Opportunity `WhatId`. Without an Opportunity, log one Contact-only Task.
The user explicitly chose logging to **all linked opportunities**, not a single
selected opportunity. A matching-limit or pagination failure must not export a
partial opportunity set.

## Data disclosure and tracking accuracy

Only confirmed sent-message events of types sent, open, click and reply are
eligible. Explicitly automated events, future events and events predating the
owner's opt-in are excluded. There is no historical backfill.

Tasks contain event identity, email subject, addressed recipient, recorded timestamp
and a signal caveat. Never export email bodies, attachments, tracked URLs,
mailbox grants or other owners' correspondence. Salesforce's record visibility
determines who can see those metadata once exported.

Pixel loads and link requests are approximate signals, never verified human reading,
clicking or recipient identity. Reply matching identifies a thread reference and
may reflect another thread participant. Sent confirmation is not delivery proof.
Do not aggregate multiple per-opportunity Tasks as multiple independent email events.

## Durable delivery and failure policy

The event primary key admits one delivery ledger row. Ownership derives only through
the event's stored message. Pin consent generation, Salesforce organization and
integration user; changed connector identity blocks sending. A new consent generation
does not replay pending work from an old subscription. Disabling/rechecking consent
stops unsubmitted destinations; a request already being submitted may still finish.

Atomic conditional claims prevent concurrent workers from submitting the same event.
Persist the complete target snapshot before the first write, and checkpoint each
confirmed Task ID before starting another target. Explicit 429 responses may retry
with bounded attempts/backoff, skipping targets whose receipts were saved. Preflight
read failures can retry safely. Definite provider rejections are blocked. Lost,
malformed or server-error write confirmations and interrupted sending rows are held
as uncertain, never automatically replayed. This favors avoiding duplicates over
pretending guaranteed exactly-once remote delivery.

Recent owner-only results show pending, submitting, confirmed, held and unmatched
events, safe reason codes and confirmed destination counts. No automatic recovery
button replays held writes. Reconcile uncertain Tasks in Salesforce using their
Glyph event marker before any separately authorized manual repair.

## Schema and regression gates

The additive settings and delivery tables have reviewed schema records, event
references, state/attempt CHECKs, a due-work index and readiness verification.
Do not alter unrelated constraints to apply them. Production schema updates use
Publish's reviewed diff only, never startup or deployment migration hooks.

Required regression suites:

- `scripts/tests/salesforce.integration.test.mjs`
- `artifacts/glyph/tests/salesforce-settings.test.tsx`

The suites exercise actual isolated PostgreSQL ownership/claims and provider mocks,
all-opportunity fan-out/deduplication, pagination, Lead/Contact matching, ambiguity,
metadata boundaries, consent/role removal, connector changes, opt-out through outages,
partial rate limiting, interrupted writes and account-specific UI state.
Real connector metadata reads prove access, not end-to-end remote Task creation.
Do not write synthetic Tasks into a real Salesforce organization merely to run tests.
