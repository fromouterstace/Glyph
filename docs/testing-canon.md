# Glyph testing canon and regression gates

## Whole-app route and feature inventory

`regression-inventory.contract.test.mjs` parses the real frontend JSX routes
and lazy page imports. Every declared route must have a concrete smoke path,
and every lazy page must be required in compiled asset smoke. New routes,
computed paths, missing chunks, malformed JSX and misleading route comments
have negative controls. This checks shell delivery and compiled imports, not
successful signed-in rendering or a completed user journey.

Runtime and published smoke include Sequences, sequence detail and the
administrator settings route. They also deny anonymous and forged-identity
reads of Slack settings, Salesforce settings and sequences. These added
integration probes are read-only: they never send connection-test messages or
enable forwarding. The fresh production runtime gate exercises the same smoke
implementation against its freshly built artifact.

The required discovery inventory includes all currently reviewed UI and
service suites, including Library upload/storage and owner-context isolation.
Dedicated-runner omission checks also retain the database integrity,
publish-repair and source-structure contracts. A discovered test is not evidence
that its behavior passed; the relevant runner must still execute it.

Review inventory is bidirectional: every maintained UI/service test file must
be pinned, and every pinned suite must be discovered by its configured runner.
Conventionally named new unit suites also need inventory review before the
unit CLI can run. Root contract/integration/end-to-end suite files must belong
to a reviewed dedicated runner; the gate-test runner is itself required.
Add new suites to the appropriate registry together with their tests, not
after the first green run. New directories/formats need explicit review.

The discovery preflight and an independent unit check both require the ordered
fast/complete quality stages. Removing stages, ignoring a failure with OR,
sequencing with semicolons or running gates in a pipeline/background must fail.
Real CLI fixtures exercise filesystem and root-command omissions in disposable
workspaces; fixtures never create tests in application directories.

The [November 29 regression audit](regression-protection-audit-2026-11-29.md)
records the feature/risk map, closed false-green gaps and remaining evidence
limits. Keep static critical booking cases as actual direct registrations:
comments, quoted code or dormant functions cannot satisfy case inventory.

Fresh runtime document checks must require successful HTML with no redirects
and a bounded fetch, not just correct security headers on an error response.
Readiness and web-health smoke require JSON MIME in addition to exact JSON
bodies and cache policy. Negative controls retain these independent assertions.

Slack and Salesforce controls distinguish pending administrator checks,
failed permission lookups, successful non-admin responses and Preview-only
restrictions. Their component tests reject actions with stale cached admin
data after a failed lookup, exercise retry and preserve emergency opt-out even
when administrator lookup fails in Preview. They do not prove real provider
delivery, change integration opt-in or bypass backend authorization.

Owner-scoped integration settings and routers inherit the raw database-access
lint prohibition. Cross-owner queue workers are intentionally separate reviewed
boundaries, not incorrectly treated as owner-only data readers.

### Audit evidence limits

The API artifact build must type-check before esbuild runs. Esbuild transpiles
TypeScript without checking undefined identifiers; a successful bundle alone
does not establish that the server can start. The build gate has positive and
negative controls that require a type error to stop bundling before the previous
compiled output is removed. Keep real process liveness/readiness checks as
separate runtime evidence.

Passing these checks cannot establish absence of every regression. Selected
source coverage is not whole-app branch coverage. Public smoke cannot verify
signed-in UI interactions; simulated integration writes do not prove real
Gmail, Slack or Salesforce delivery. Provider consent, connector grants,
browser extensions and actual user mailboxes require separately authorized
live evidence. Keep existing release failures blocking rather than relaxing
thresholds to obtain a green result.

## Gmail copy-edit tracking regression gates

Adding Glyph once must survive ordinary body edits. The required extension
contracts exercise debounced refresh, original destination URLs, new links,
stale responses, recipient changes during asynchronous work, whole-body
replacement, Calendar insertion, removal, compose closure and native Send.
They also cover mutation-only edits, no-op scans, recovery after a failed
refresh and isolation between open compose windows. These use simulated Gmail
DOM and time; they do not prove compatibility with every live Gmail rollout.

`pnpm check:extension` builds the downloadable extension and compares every
source file byte-for-byte with the ZIP, including its manifest. A valid but stale
ZIP must fail. The main quality chain requires this gate before running tests;
a negative control verifies that its failure stops the chain. The built-asset
CLI also checks parity against the final artifact ZIP, not just the public input.
Existing runtime HTTP and published smoke retain archive structure, entrypoint,
checksum and recognizable-secret checks; public smoke does not have checkout
source and therefore does not claim source parity.

Keep the existing 50/100/150/200-line test-body budgets and required-runner
inventory. Never weaken identity checks, intercept Send, add automatic sending,
or send live email merely to verify copy refresh. Passing these gates reduces
known regression risk; it does not establish a numerical failure probability.

## Slack activity forwarding

The [Slack contract](slack-alerts.md) identifies the mandatory service/UI suites.
Verify account isolation, role revocation and emergency opt-out, explicit consent,
all supported signals, fresh eligibility, concurrent claims, rate limits and held
uncertainty. A synthetic Slack post is not evidence of real event delivery.
Use isolated PostgreSQL and mocked provider writes for regression tests.

## Discord activity forwarding

The
[Discord contract](discord-alerts.md) requires isolated PostgreSQL coverage for
new-event queueing across accounts, exact event allowlisting, confirmed-send
eligibility, automated-event exclusion, payload minimization, concurrent
claims, bounded explicit-429 retries, and no retry after an ambiguous outcome.
Mock the webhook transport; never post to the configured live webhook from an
automated test. These checks do not prove deployed secret availability or real
Discord delivery.

## Salesforce activity export

Salesforce activity export must retain the
[matching and delivery regression suites](salesforce-activity.md). Exercise actual
isolated PostgreSQL claims and mocked writes; read-only native connection verification
is not evidence of end-to-end Task creation in Salesforce.

The installed Salesforce connector SDK has its own required service suite,
separate from application tests that mock `ReplitConnectors`. It verifies
relative API paths, connection-identifying headers, redirect-wrapped HTTP 403
responses and no SDK replay after transport failures. Application quota tests
separately require redirect-wrapped rejections to stop reads/writes without a
false daily-quota hold. These fixtures do not verify the managed destination
setting or actual Salesforce permissions.

Public smoke must also deny anonymous and forged-identity access to report
discovery, report recipients and object/field/record discovery. These probes
must stop before provider access; they never verify a connection, run a report,
enroll recipients, export activity or consume Salesforce quota intentionally.

## Salesforce CRM mirror and email-to-Contacted automation

The automatic Lead/Opportunity mirror and approved Lead status automation must
keep their required UI and service tests in
[the discovery inventory](../scripts/lib/composer-test-inventory.mjs): the
[directory UI suite](../artifacts/glyph/tests/salesforce-crm.test.tsx), the
[mirror integration suite](../scripts/tests/salesforce-crm.integration.test.mjs)
and the
[Lead status integration suite](../scripts/tests/salesforce-lead-status.integration.test.mjs).
The service suites verify paginated/resumable PostgreSQL mirrors, connection
fencing, privacy boundaries and confirmed Salesforce status updates; they use
isolated databases and mocked provider writes. They must not send mail or
rewrite converted or later-stage Leads.

These required Vitest service suites are discovery-checked and run by
`check:all`, but are not included in the separate Node selected-source coverage
threshold. Do not describe that selected inventory as full-service or whole-app
line/branch coverage.

Smoke must reject anonymous and forged-identity reads of both shared Salesforce
directories, plus anonymous requests to queue an administrator sync. This is a
separate boundary from the owner's private Glyph opportunities and from
owner/admin checks in service integration tests. A route rendering or successful
source read does not prove that authorization holds.

## Salesforce sequence personalization and web compose

Keep the field insertion and copy-preview UI tests, plus the isolated
`salesforce-fields`, `salesforce-leads` and `sequences` service suites in the
required discovery inventory. They protect administrator and connector
authorization, fresh field metadata, configurable blank fallbacks, zero/false
values, escaped text-only rendering, no link-attribute interpolation, read-only
preview, per-Lead frozen snapshots, atomic enrollment failure and shared-detail
privacy. Web compose must continue to use one chosen record and insert literal
text shared by all recipients; draft reload must not require another Salesforce
read. `scripts/test-sequence-personalization.mjs` remains in the
critical-function coverage inventory. The UI/service Vitest suites are run by
the composer/full gates, not counted in the separate numeric Node
source-coverage threshold.

Keep the user-selected 50/100/150/200-line budgets and per-suite omission
negative controls. Local provider mocks do not establish published Salesforce
permissions, provider automations or production data access.

## Automatic email sequences

The [Sequences contract](sequences.md) defines automatic sending, owner-scoped
contact enrollment, reply stops, durable claims, uncertainty holds and the
always-running-host requirement. The required Sequences integration and UI suites
must remain in discovery. Production acceptance is separate from isolated tests:
use the explicitly designated sender/recipient, never silently substitute an
account, and never run real sends from Preview.

Named reporting-group and automatic-cohort Start/Stop coverage must exercise
owner isolation, explicit confirmation, and serialization with membership edits
and worker claims. Saved-group controls require the revision the owner reviewed;
stale or missing revisions must not change state. Start may resume only eligible
paused enrollments, including when the parent sequence is already active, while
leaving `needs_attention` and terminal enrollments unchanged. Stop pauses active
enrollments but leaves processing sends untouched. Verify controls do not change
membership, recipients, copy, schedules, reply suppression or retry behavior.
UI tests must explain that Start can release due email and that in-flight sends
cannot be recalled by Stop.
Worker-observability tests must cover startup, periodic heartbeat, due-queue
no-progress and long-running-batch signals, while proving logs contain only
aggregate counts and fixed phase labels—not owner/recipient identifiers, message
content, provider URLs or raw exceptions.

Sequence authoring must reuse the rich email editor and retain sanitized HTML
plus plain text through save/reload, immutable enrollment snapshots and actual
outgoing MIME. Keep legacy text-only steps supported. Cover editor identity
through reorder/removal, HTML limits and sanitization, and tracked labeled links;
a visible formatting toolbar alone is not evidence of working formatted sends.

Salesforce report enrollment must cover Lead and Contact detail rows, record ID
provenance, grouped/duplicate report rows, explicit partial-results warnings,
membership fingerprints, source opt-outs and field permissions, organization and
principal changes, admin/same-origin/Preview restrictions, and atomic imports
with preserved contact identities and frozen personalized A/B copy. UI cases must
preserve selection and consent while paging the same unchanged report; selections
and consent must apply only to the exact organization, report and fingerprint.
Block stale rows and verify successful cache invalidation. Report-wide select-all
must stop at 2,000, skip
ineligible rows, require complete detail pages, and retain explicit permission
confirmation before the atomic enrollment request.

Follow-up threading must be exercised through the real sequence worker with
mocked owner-bound Gmail metadata and sends. Assert first-send independence,
subsequent Gmail thread IDs and RFC reply headers, unchanged original subject,
distinct tracking per step, recipient/enrollment isolation, and held work on
missing/mismatched original metadata or incomplete attempt history. Preserve
reply-stop, concurrency and no-retry cases. Already-delivered email must never
be resent as a threading repair.

Sequence A/B coverage must verify whole-sequence variant consistency, shared
versioned copy IDs that rotate when any step changes, balanced allocation across
batches and concurrent enrollment calls, skips/failures not consuming allocations,
legacy snapshot preservation, Salesforce-resolved variant snapshots,
immutable sends after template edits, owner-only analytics, and aggregation of
confirmed sends, replies, click signals and approximate pixel loads. Keep provider
sends mocked; do not add automatic winner selection or rollout. UI tests must
exercise copy editing and field insertion in both variants, plus the shared delay
and fixed-assignment explanation. Continue enforcing the 50/100/150/200-line
test-body budgets.

Readiness must include every new table, column, CHECK, support key and foreign
key. Inspect actual Publish statements as well as summary flags: an apparently
non-destructive summary is not permission to remove an index or an unrelated
table. Keep schema/hosting blockers visible until independently resolved.

## Authentication regression and evidence boundaries

Follow [the authentication contract](authentication.md). Required auth-form
coverage includes framed sign-in and sign-up handoff, base paths, same-origin
destinations, no query/hash forwarding and opener isolation. Top-level forms must
retain redirect OAuth and base-aware callback paths; frame handling must not
bypass the private API's independent authentication checks.

Programmatic Clerk sessions prove app behavior, not real Google SSO. A rendered
sign-in card or HTTP 200 from Google's identifier page does not prove the affected
account can finish callback, preserve its session or access private APIs.
Distinguish Clerk login from Gmail/Calendar consent when recording a 403.
Retain the same 50/100/150/200 test-body budgets.

## Type-aware async and complexity checks

Frontend and API lint both enforce type-aware Promise handling. Negative controls
in the quality-gate suite must demonstrate that floating Promises, asynchronous
callbacks passed to void-only APIs, awaiting non-Promises, and excessive
complexity fail the gate. Retry UI tests cover synchronous throws, rejected
Promises, and duplicate-click prevention; cache-refresh tests ensure message
lists and details are not invalidated twice for one refresh.

The enforced modified-cyclomatic-complexity ceiling is **12 per function**,
not the former advisory 12 / enforced 20 split. The same ESLint scope includes
API, Glyph, shared libraries, Gmail extension, mockup sandbox and maintained
scripts/tests. The standard quality and release chains run
`pnpm check:complexity` to inventory every measured function and `pnpm lint`
to enforce the ceiling.
Negative controls prove score 12 passes and score 13 fails in each source area.
Generated/vendor/build output exclusions remain unchanged. JavaScript modules
and TypeScript `.ts`/`.tsx` are measured; declaration/config formats outside
ESLint's maintained-source scope must not be described as audited functions.
The existing 50/100/150/200 test-function budgets remain in force.
The [complexity closure audit](complexity-zero-audit-2026-11-29.md) records the
complete baseline inventory, refactor boundaries and verification evidence.

Keep explicit storage-auth construction on Replit's federation sidecar.
Construction regression checks must pin the credential/token endpoints,
audience, token format, universe and storage scope and reject the deprecated
generic credentials constructor. Do not suppress warnings, switch credential
sources, or use a local construction test as proof of live storage access.
Live read-only storage evidence and fresh startup warning checks are separate.

## Booking confirmation delivery

Coverage must verify both organizer and guest recipients, the
**[guest's name] - Frevana** title, Pacific winter/summer times without shifting
stored instants, encrypted queued recipient metadata, clearing after send,
atomic claims, replay idempotency, uncertain-send reconciliation, mailbox-change
isolation and PostgreSQL orphan/status constraints. The required booking
inventory pins these cases. Use provider mocks with real isolated PostgreSQL;
never send real invitations or confirmations as an unattended test. Production
inbox delivery still needs a controlled, explicitly approved live verification.
Keep the existing 50/100/150/200-line limits.

## Server reliability regression boundaries

The required unit inventory includes proxy-deadline cleanup/expiry, sampled
warning privacy, operation timing and session-health retry policy. Critical
coverage includes the real proxy deadline and the browser session-health store.
The service inventory includes real HTTP keep-alive reuse through the auth proxy;
thirty requests must keep a stable socket listener count and preserve upstream
404 bodies. Import tests cover successful-cache hits, expiry, failure recovery
and owner isolation. UI coverage exercises the actual query client and confirms
that a 401 stops polling without clearing cached correspondence or unsaved edits.

Personal Gmail transport contracts also require ten healthy reads to perform no
locking token transactions, while a write retains its existing transaction path.
Expired tokens must still refresh under a lock, and disconnects/reconnects must
reject old generations before provider access. Ownership contracts require ten
overlapping checks for one owner to share one fresh verification, then require
the next check to observe a mailbox change. Failed checks and different owners
must never share retained authorization. These are deterministic work-count
checks, not a production latency benchmark.

Legacy Gmail sync tests must also prove read cancellation reaches response
headers and body, leaves unverified drafts pending, and permits a later scan.
Retain the real connector SDK fetch-adapter contract: a signal accepted by a
mocked adapter alone is not evidence that the installed SDK forwards it.
Writes must not inherit a shorter scan timeout or gain automatic replay.

Gmail and Calendar OAuth denial screens must explain that a Google-hosted 403 can
require the account to be added to the Google Cloud OAuth test-user audience.
These UI checks diagnose provider configuration; they do not establish Google-side
consent, API enablement or live account access.

The production web contract and fresh runtime smoke verify uncached JSON
liveness rather than accepting a 200 SPA document. Public smoke verifies API
readiness on both registered origins, plus actual document and asset delivery.
The public deployment edge does not route `/healthz`; it is an internal web
startup probe checked by the fresh-build runtime gate, not a public endpoint.
Every response read by smoke must carry `X-Content-Type-Options: nosniff`;
public HTTPS responses must also retain HSTS. Negative controls remove these
headers from API, asset, ZIP and tracking responses to prove failure.
Keep the existing 50/100/150/200-line
unit/contract/integration/end-to-end test-body budgets and discovery negative
controls. These checks do not prove production latency, provider-session
recovery or continuous availability; post-publish telemetry remains necessary.

See the [documentation map](index.md) and [safeguard evidence boundaries](safety-status.md).

## Conversation regression boundaries

Companies add mandatory domain/profile unit coverage, profile UI suites and
owner-isolated PostgreSQL service coverage. Smoke must deny anonymous and
spoofed company reads and profile writes; readiness must include company storage.
See [Companies](companies.md) for semantics and release limitations.

### Calendar availability regression boundaries

The required fast suite covers invalid dates/time zones, custom-hours validation,
DST conversion, busy-interval exclusion and the 30-suggestion cap. Isolated
PostgreSQL/Google mocks cover owner-scoped preferences, incremental free/busy-only
OAuth, primary-calendar requests and responses without event metadata. UI tests
verify selected times are inserted into an existing rich draft and that reconnect
is available after a provider rejection. Extension contract tests cover native
Gmail insertion, preserved drafts/quotes/attachments, unchanged Send, caller and
account boundaries, allowed bridge routes, multiple windows and stale requests.
Provider tests distinguish disabled API, scope and quota failures without leaking
raw responses or erasing Gmail grants. Invalid busy ranges must fail closed. Anonymous HTTP
probes discover every Calendar route. No test sends a real email, contacts a real
Google account, creates a real Calendar event, or proves the published consent
configuration. Booking-link tests must cover side-effect-free GETs, explicit
confirmation, owner isolation, hashed guest identifiers, expiry and one-use
semantics, same-owner overlap/concurrency, provider 409 reconciliation, canonical
HTTPS URLs, no-referrer behavior, guest-form reset between link tokens, and the
signed-out recipient page. Fresh runtime smoke must serve the booking page and
require both availability and recipient-booking chunks; UI and integration suites
must be present in the mandatory test inventory.

Keep conversation evidence, service integration, and UI suites in mandatory
discovery. Cover unrelated matching subjects, missing/late ancestors, owner
separation, concurrent imports, deterministic chronology, filtering before
pagination, and original-message tracking retention. Negative smoke and HTTP
checks must reject anonymous conversation reads. Preserve the existing
50/100/150/200-line budgets; neither test counts nor passing suites prove a
numerical regression probability.

The [November 12 application coverage audit](test-coverage-audit-2026-11-12.md)
records route-discovered authentication probes, required isolated alert-queue
tests, Companies directory/navigation coverage and fresh-build runtime verification.
Maintain the same 50/100/150/200 budgets; do not confuse selected coverage with
whole-app certainty.

## Database change safety

Delivery ownership hardening is a two-stage rollout: publish composite support
indexes before dependent foreign keys. The integrity integration suite rehearses
the future owner/message and message/event constraints only in a rolled-back
test schema; do not mistake rehearsal success for real database enforcement.
Stage-one readiness negative controls remove or weaken the support indexes.
Retain the existing alert queue retry and deduplication tests unchanged.

Message and alert-delivery lifecycle checks are represented in the semantic
contract and isolated PostgreSQL tests. Every accepted status is exercised;
unknown values and sent rows missing their confirmation fields are rejected.
Readiness negative controls remove each check and replace it with a same-named
weaker rule. Application transaction tests remain responsible for serialized
state transitions and uncertain-send recovery. Keep the existing
50/100/150/200-line test-function budgets; do not infer a numerical regression
probability from this coverage.

Contact identity tests must prove the database accepts normalized addresses,
rejects uppercase/whitespace and malformed addresses, rejects suffix casing or
domain mismatches, blocks case-only duplicates within one owner, and permits the
same address for another owner. Readiness must fail when either canonical-email
check is missing or weakened. Keep each test body within the same
50/100/150/200-line budgets.

Calendar integrity tests must prove PostgreSQL rejects duplicate weekdays,
malformed slot objects or timestamps, intervals that do not match the requested
duration, and booked start/end values that are not one offered slot. The API
must reject unsupported duration increments, reversed or overlapping options;
valid offsets must retain the existing UTC ISO storage and Pacific display
behavior. Readiness tests must fail for missing or weakened calendar checks,
and the count-only preflight must run against isolated PostgreSQL fixtures.
Production preflight is read-only; publishing is the only production schema
application path. Keep the same 50/100/150/200-line budgets.

`pnpm check:database` runs before quality/build and in post-merge. CI additionally
supplies the PR/push base to reject edits/deletion of existing review history.
The mandatory `test-database-safety.mjs` suite uses small independent unit and
negative-control cases under the 50-line test-function budget; the existing
100/150/200 contract/integration/E2E budgets remain unchanged. It covers blocked
SQL, schema inventory drift, review sequencing/evidence, immutable history, dev
target/force rejection, process exit before database access, deploy/runtime DDL
patterns, and quality/build/CI wiring. These checks do not connect to PostgreSQL.

The existing isolated PostgreSQL contracts remain necessary, but they do not
verify production recovery. Before schema changes, require the manual gates in
[database safety](database-safety.md): a reviewed actual Publish diff, verified
recovery point, isolated restore rehearsal, compatible application versions and
explicit destructive-change approval. Never simulate success with empty evidence
or describe a static lint pass as a completed backup or clone test.

The [2026-11-08 coverage audit](test-coverage-audit-2026-11-08.md) records the
expanded critical-suite inventory, built/lazy-asset and ZIP integrity gates,
process-test correction, and remaining live-provider evidence boundaries.

### Retained-state and permission boundaries

The mandatory `retained-state.integration.test.mjs` suite proves draft archival,
active-view exclusion, stale-send rejection, retired-link inaccessibility and
immutable active link mappings against isolated PostgreSQL. OAuth and rich-composer
suites additionally verify cleared consumed verifiers, retained attachment rows
and valid bytes, rejected-upload cleanup and owner-specific retention quotas.

Keep `test-database-access.mjs` and the actual restricted-role PostgreSQL tests.
Configuration checks must prove fixtures refuse a configured runtime connection
override and missing required runtime configuration fails before connecting.
These subprocess/CLI checks are boundary tests in the fast runner, not evidence
of a live connection. Neither the URL override nor a fixture role provisions or
proves production least privilege, two-person approval or backup recovery.

Fixed-window budget tests must control the clock across both budget setup and
the request; do not weaken admission assertions to tolerate real minute changes.
Preserve the 50/100/150/200-line limits and discovery negative controls.

## Route delivery

### HTML browser-security regression gates

Production HTML is served by `artifacts/glyph/server`, while development stays on
Vite. `scripts/web-serving.contract.test.mjs` checks real GET/HEAD responses under
both Host values, deep links, base paths, caching, ZIP integrity, rejected files,
and non-HTML API failures. `scripts/check-web-server.mjs` repeats delivery checks
against the real compiled output during the artifact build. A gate negative
control proves its failure prevents a successful build.

Local Vite delivery has a separate `X-Content-Type-Options: nosniff` check.
Vite's injected Replit development-banner route can finish a response before
ordinary middleware, so the header plugin must remain ordered ahead of it.
`pnpm check:smoke` follows the injected asset from a real development page and
checks its response; the contract suite pins the middleware order. This local
check does not replace the compiled-server or published-origin checks below.

The independent `scripts/lib/document-security.mjs` response oracle must not import
the server's policy. Required unit suites cover missing headers, conflicting CSP
duplicates, HEAD-only failures, weakened HSTS, and multi-origin failure propagation.
Source configuration or header strings inside HTML never substitute for real
response headers. Keep the existing 50/100/150/200-line test-body limits, required
suite inventory, no skips/focus, and negative gate controls.

Published smoke must also reject invalid bearer tokens, untrusted owner/Clerk/test
identity headers, and their combination on representative private APIs. Require
401 JSON errors, not redirects or HTML fallbacks. Require both GET and HEAD to
return 404 for `/.env`, `/.git/config` and `/package.json`; production-serving
contracts use real synthetic files to prove exclusion even when those files exist.

Build and published-asset gates reject recognizable private-key, Clerk server-key,
Google client-secret/access-token, GitHub-token and credential-bearing database-URL
formats. Scan HTML, the reachable JS/CSS graph and unpacked extension entries.
Error reports include only the resource path and credential category, never the
matching value. Synthetic poison fixtures must prove rejection and redaction.
Clerk publishable keys are public configuration, not server secrets. Pattern
checks cannot prove arbitrary secrets are absent or replace rotation after a
confirmed exposure; they never read secret environment values for comparison.

`pnpm check:published https://glyph.rocks https://glyph-mail.replit.app` runs the
complete safe smoke on both origins, including document GET/HEAD and edge HSTS.
It attempts both even if one fails and exits nonzero if either fails. This is a
post-publish release acceptance check, not a pre-publish build dependency: the old
release may legitimately fail while its replacement is being built. Never weaken
it to accept an old release or present a successful build as live evidence.

Scheduled GitHub smoke uses repository variables `GLYPH_SMOKE_ORIGIN` (primary)
and `GLYPH_SMOKE_ADDITIONAL_ORIGINS` (space-separated aliases). Both are required;
missing, duplicate, HTTP, credential-bearing or non-origin targets fail closed.
The primary must normalize to `https://glyph.rocks`; an alias, arbitrary HTTPS
site or lookalike cannot replace it. A contract pins agreement between the
frontend origin, extension trust policy/permission and release-smoke primary.
Alias checks protect compatibility without making the alias a second canonical
user workflow.
The checked-in schedule does not prove the repository has been connected, its
variables configured, or its workflow enabled. Per-origin UTC outcomes are retained
in the existing workflow artifact, and any unhealthy outcome keeps the incident
open and the workflow failed. Controlled real-browser sign-in/OAuth/extension
checks remain separate; anonymous HTTP smoke does not prove them.

The Glyph artifact build validates Vite's production manifest with
`scripts/check-route-chunks.mjs`. All protected pages must remain distinct lazy
entries outside the initial static import graph. Loading occurs inside the
sign-in gate; the app shell remains available while a page loads. The email
composer must also stay out of the Emails route's static graph. Its route and
deferred composer bundles have explicit size budgets with pass/fail fixtures;
both the initial-app and Emails first-load JavaScript graphs are budgeted too.
The real rich-email renderer suite is a required UI-discovery boundary; it tests
allowlisted formatting, safe links, and rejection of active or unsafe markup.
`scripts/test-bundle-budget.mjs` and `scripts/test-route-chunks.mjs` protect the
budgets and static/dynamic import boundary. The API artifact build checks its
actual source map: production must preserve stack mappings without source text,
while development must retain source text. `scripts/test-api-build-policy.mjs`
locks this behavior and the small API external-package allowlist so speculative
dependencies do not silently return. Root and Replit release commands must run
checks first, then scope `NODE_ENV=production` only to artifact builds.
After this manifest gate, `scripts/check-built-assets.mjs` traverses the real
compiled asset graph and validates extension ZIP integrity and runtime files.
The same graph/package validators run in anonymous delivery smoke against HTTP
responses; separate synthetic unauthenticated write probes must be denied.
`artifacts/glyph/tests/protected-page.test.tsx` covers deferred loading,
failure recovery and navigation. Chunk failures offer a manual reload rather
than automatically reloading a tab that may hold unsaved work.

Personal Gmail authorization invariants and release evidence are documented in
[Personal Gmail connections](gmail-per-user-oauth.md). The release integration
suite includes `scripts/tests/gmail-oauth.integration.test.mjs`, with isolated
PostgreSQL and mocked Google boundaries. These tests are not evidence of a real
Google consent grant or real delivered mail; verify that separately after publishing.

MCP OAuth, shared-read, and company-research coverage is in
`scripts/tests/mcp-oauth.integration.test.mjs`,
`scripts/tests/mcp-shared-reads.integration.test.mjs`, and
`scripts/tests/mcp-company-research.integration.test.mjs`; the database-backed
service runner discovers them through `pnpm check:integration`.
The browser OAuth test at `scripts/tests/mcp-oauth.browser.e2e.test.mjs` drives
the real consent page through a loopback callback, authorization-code exchange,
and revocation using an isolated database and test-only Clerk identity. It
checks the initial same-origin sign-in return, then resumes that return with the
fixture identity. This verifies Glyph's browser consent journey, not a real
Clerk sign-in, Google consent, or Claude connection.
`pnpm check:mcp` runs the focused MCP unit, contract and database-backed
integration/browser suites. Research reauthorization-link tests must prove client-bound
callbacks, S256 PKCE, preserved current scopes, owner consent, and no change to
an existing token. Redirect allowlisting and bounded-window rate limits are
unit-covered and included in selected-source coverage; a bounded-key eviction
edge has a regression test.
A case inventory pins the important auth, privacy, enrollee-scope, pagination,
revocation and no-deletion tests to their runners.

The local `pnpm check:http` gate verifies public OAuth metadata, the same-origin
sign-in return, malformed token/revocation rejection, and anonymous or
forged-identity MCP requests. Published smoke remains read-only; the isolated
database/browser suites exercise state-changing OAuth endpoints instead. The fresh runtime and published
smokes also require the supported scopes, protected-resource metadata and an
unauthenticated MCP challenge; negative controls reject missing scope metadata
or a successful anonymous request. These suites exercise two Glyph identities,
PKCE, consent replay protection, owner-private Opportunities, shared business
records, scoped shared sequence enrollee identities, stable bounded paging,
legacy-grant isolation, token rotation/revocation and omission of
recipient-specific sequence snapshots. They do not replace a real Claude
connection or production readiness check.

The complete product, privacy, safety, release, and supplied meaningful-test
guidance is [Glyph's engineering canon](glyph-canon.md). This file specifies
the executable gates and the current test evidence; consult the canon when
choosing behavior to test.

The follow-up safeguards and their scope are documented in
[test-gap closure](test-gap-closure.md): controlled extension clocks,
authenticated owner isolation, real adapter/service journey contracts, and a
required-source LCOV inventory. The database integration command includes those
service suites; the running-app HTTP gate also rejects test-only identity headers.

## Business truth comes first

Every test names the rule it proves and uses Arrange–Act–Assert. Prefer one act,
one focused fixture, and one assertion cluster (outcome plus invariants). Lint
enforces these per-test function budgets, excluding blank lines and comments:

| Test layer  | Maximum lines | Typical scope                                            |
| ----------- | ------------: | -------------------------------------------------------- |
| Unit        |            50 | Pure logic and isolated UI behavior                      |
| Contract    |           100 | One module boundary, adapter, or source/runtime contract |
| Integration |           150 | One behavior spanning the service and a real dependency  |
| End-to-end  |           200 | One user-visible journey and at most one high-risk edge  |

Reusable setup and fixtures should live in separate helpers rather than inflate
the test case. Do not inflate assertions to chase counts. A sequence is
appropriate only when the rule itself is sequential, such as extension
invalidation or duplicate-request handling.

NQT examples in the source guidance are not Glyph schema requirements. Use Glyph's
actual message IDs, opaque tokens, owner boundaries and standard email headers.
Never implement QBR identifiers or change customer data just to fit a fixture.

## Audit findings addressed

The starting suite tested many pure and UI behaviors, but the HTTP checks were
outside the normal check command, database constraints had no executable
integration suite, coverage had no enforced budget, test discovery used a
hand-maintained list, no named validations were registered, and publishing
artifact builds did not require the complete fast gate. These gaps are now
covered by the layers below. Running-app HTTP contracts deliberately remain a
separate explicit gate because an autonomous unit run must not require a server.
They are included in `check:all`, not silently treated as CI-passing unit tests.

## Repeatable commands

`pnpm check:structure` rejects unreachable Glyph frontend and API production sources using
compiler-resolved app/test/config roots. Opaque production imports require
explicit graph support. This conservative gate does not classify every unused
export or generated library API. Real-CLI contract fixtures must fail for an
orphan file or opaque import in either shipped app, and retain each actual
entrypoint. Source roots remain conservative: test/config references may retain
a file that production alone does not use. See the
[simplification audit](simplification-audit-2026-11-12.md). Its failure must stop
the quality/build chain rather than becoming an advisory warning.

`pnpm check:docs` is mandatory in `pnpm check` and validates local links,
maintained root-command references and documentation indexing without network
or database access. Its maintained inventory includes authentication, Library,
Calendar, database semantic integrity/roadmap, security activation and the
guardrail register, not only the original product contracts. Negative controls
must reject a missing maintained contract or an omitted index entry. This
structural gate does not fact-check prose or authorize an operational action.

Private-route discovery must reject duplicate method/path declarations, including
equivalent parameter names, case variants and trailing slashes under the current
default Express routing rules. An explicit HEAD override and GET on the same
path are distinct declarations. Case variants of the Glyph namespace must not
escape auth probes. If router matching options change, review these assumptions.

The mailbox router must serve its Contacts/Companies children when mounted
without sibling routers, while denying anonymous reads and cross-origin writes
before provider access. OAuth callback tests must prove HEAD neither claims
state nor exchanges a code, and the following GET can complete the same state.
`pnpm check:runtime` is also mandatory in `check:all`:
it requires development/disposable CI PostgreSQL and valid Clerk test keys,
refuses a production parent and verifies fresh web output with actual API auth.
The full chain does not require a running Preview. The independent `check:http`
gate also owns an isolated API. Only `check:http:live` and `check:smoke` target
an already-running app/proxy; a bundle-only build is not release acceptance.

| Command                            | Purpose                                                                                                                                                                      | Dependencies                                                 |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `pnpm check`                       | Zero-warning lint, verified formatting, strict TypeScript, unit/CLI checks, local source-contract tests, mocked UI tests, critical coverage and build-gate negative-controls | Installed packages; no Gmail, database, or running app       |
| `pnpm check:integration`           | Actual PostgreSQL constraints, production tracking router, and browser OAuth journey                                                                                         | Development/test PostgreSQL; schema create/drop; Chromium    |
| `pnpm check:mcp`                   | Focused MCP unit, contract, PostgreSQL integration, and browser OAuth suites                                                                                                 | Development/test PostgreSQL; schema create/drop; Chromium    |
| `pnpm check:http`                  | Anonymous access, image responses, authentication/write boundaries, MCP OAuth metadata and anonymous endpoint challenge                                                      | Test database and Clerk test keys; owns an ephemeral API     |
| `pnpm check:http:live`             | The same HTTP contracts against an explicitly running local target                                                                                                           | Local app/proxy on port 80 or `GLYPH_HTTP_BASE_URL`          |
| `pnpm check:smoke`                 | Read-only page, entry-asset, extension-download, anonymous API and invalid-token delivery checks                                                                             | Running local app/proxy; bounded startup-health preflight    |
| `pnpm check:all`                   | Fast checks, database contracts and the fresh production runtime harness, including HTTP and smoke                                                                           | Test database, Clerk test keys, Chromium; no running Preview |
| `PORT=3000 BASE_PATH=/ pnpm build` | Fast checks followed by both production artifact bundles                                                                                                                     | Installed packages                                           |

The ordinary API and web `build` commands run the fast gate before bundling, so
configured publishing builds are gated too. `build:artifact` is the internal
ungated bundle primitive used _after_ a successful root preflight; it is not a
release command. Development startup remains fast and does not run the gate.
Negative-control tests prove a failed preflight prevents each configured build.
The complete gate also executes smoke and propagates a smoke failure. The UI test
entrypoint explicitly selects test mode, with a negative control for inherited
production mode. HTTP contracts wait up to 15 seconds for healthy API JSON before
their assertions; they do not retry a failed security or persistence assertion.
The `http-contracts` validation workflow calls `check:http`, which starts a real
API on a dynamically assigned loopback port with a disposable database schema.
It does not depend on the managed API workflow or proxy port 80, does not mock
Clerk, and refuses missing test credentials or a production parent. It skips only
the web build/smoke portion of the runtime harness, not any HTTP contracts, and
always tears down its API and schema after success or failure.
The Replit `release` validation runs `pnpm check:all` before building both
production artifacts. `check:all` also requires `pnpm check:runtime`, which
builds current web output and runs real API HTTP contracts plus compiled-asset
smoke against isolated PostgreSQL and ephemeral local servers.
The complete gate does not separately aim production-document smoke checks at
Vite Preview. `check:http:live` and `check:smoke` remain available for an explicit
running target; the release command executes both inside the fresh production harness.
Negative controls verify that either nested HTTP or smoke failure prevents
runtime success. Production header requirements are not relaxed for Preview.
GitHub Actions now runs this runtime gate after fast builds and PostgreSQL
integration. Valid Clerk test keys must be configured in GitHub secrets; missing
keys fail explicitly, never disable authentication. Remote secret availability
and branch protection remain separate unverified prerequisites.

GitHub Actions runs gated builds and PostgreSQL integration on pull requests and
main pushes using a disposable PostgreSQL service. This workflow activates when
the repository is pushed to GitHub. Require its `quality` job in branch protection
there; a workflow file cannot enforce repository protection settings itself.
Replit named validations expose the same commands without requiring GitHub.

## Risk-weighted coverage, not a promised defect percentage

### Contact navigation and profile regression protection

The contact directory must lead to a protected `/contacts/:id` page. The
`contact-navigation` UI suite exercises actual Wouter links/routing, React Query,
the generated API client and JSON/error responses; only network and external
authentication boundaries are replaced. It verifies direct profile loads,
independent pagination, A → B → A pagination resets, pending-request identity
separation, finite polling configuration, refreshed counts, 404 handling and
recovery after server errors. Keep it mandatory in the discovery inventory.

The actual App route wiring has a separate source contract and negative controls
for omitted routes/protection. This complements, not replaces, the existing
sign-in-wall behavioral suite. PostgreSQL contact-profile integration tests
cover cross-owner/anonymous rejection, exact case-insensitive primary/To/Cc/Bcc
matching, duplicates, unrelated-event isolation, bounded/stable paging, Unicode
excerpts, malformed offsets, payload privacy and honest communication dates.

Published smoke requires both Contacts and contact-profile chunks to be
reachable from the served JavaScript graph on **both** configured HTTPS origins.
An HTML 200, an old entry with neither page reference, or an unreferenced file
cannot satisfy that gate. Negative controls remove each required chunk, and
unit-suite discovery itself is fail-closed. The production build also retains
the independent protected-route chunk gate.

These checks follow the 50/100/150/200-line budgets above. They do not establish
a numerical defect probability, verify a human opening mail, refresh JavaScript
in an already-open browser tab, or prove signed-in live browser behavior.
After publishing, reload the production tab and verify contact navigation with
controlled account access. Preserve unsaved drafts; do not force-reload tabs.

### Web-composer regression protection

#### Threaded Reply and Reply all

The reply unit, UI and service suites are mandatory discovery boundaries, not
just files matched by a broad glob. `web-reply-headers` is also a required source
in the risk-weighted coverage report. Deleting a suite, excluding it from a
runner or omitting that source from coverage must fail; negative controls
exercise these failures. See [the threaded-reply audit](threaded-reply-regression-audit.md)
for the verified scope and remaining evidence gaps.

Keep regression cases for recipient caps/self-exclusion/Bcc privacy, RFC/MIME
ancestry, multi-generation replies, fresh tracking identity, no inherited
attachments, forged ownership/context, malformed Gmail JSON/types, archived or
changed parents, concurrent sends, and uncertain sends without automatic retries.
Exercise the actual conversation component through polling, loading/error states
and keyed identity round trips; a stand-in fixture alone cannot prove its
editable-session lifetime.

Reply smoke uses an unauthenticated POST against a nonexistent fixture ID, then
repeats it with an invalid bearer token, spoofed owner/test headers and both.
Every response must be a JSON 401. No authenticated draft or email is created.
Negative controls must detect a bypass of any of those credential boundaries.
The complete release chain must propagate **each** quality, integration, HTTP
and smoke failure; checking only the smoke command is insufficient.

`pnpm check:composer` is a fail-closed **discovery inventory**, not a substitute
for executing tests. It asks both real Vitest configurations which files they
discover and requires the composer lifecycle, rich editor, private attachments,
delivery-origin, recipient, owner-isolation, connector-failure and send lifecycle
suites. Deleting or excluding a required suite fails the fast gate. Negative
controls prove both the inventory CLI and its inclusion in `pnpm check` fail
closed. The normal `pnpm test` executes the UI suites; `pnpm check:integration`
executes the PostgreSQL/service suites. Both run in `pnpm check:all`.

Focused UI cases cover failed saves preventing confirmation, explicit cancellation,
failed sends retaining edits/files without automatic retries, pending-send
controls, settings failure revoking confirmation, and invalid/duplicate/empty
recipient groups. Attachment cases reject failed byte uploads and failed
finalization without adding unverified files. The service layer confirms that
retrying a confirmed send yields one provider submission and one persisted Sent
event, with rich content retained after reload. Existing atomic-claim cases
cover concurrent draft edits and concurrent sends.

Smoke checks anonymous message-detail and attachment downloads as well as
the list/settings endpoints. Read probes use GET and nonexistent fixture IDs;
the reply probes above use denied POSTs. They cannot send mail, upload files,
or generate customer engagement. Smoke
checks HTML/asset delivery and unauthenticated boundaries, **not** execution of
the composer, authenticated delivery, or recipient-side Gmail behavior.

All additions follow the supplied single-rule/AAA guidance and existing
50/100/150/200-line budgets. They do not establish a <1% regression rate.
Send-later scheduling is not implemented or implied by these checks.

Node's built-in coverage fails the unit gate below **95% lines, 90% branches,
100% functions**, aggregated over the selected native-send verification,
provider-independent reply matching, tracking-origin policy, pixel modules,
Gmail read throttling, incremental reply-header processing, and request-log
privacy/correlation serializers, plus owner-scoped message presentation.
Both frontend and backend origin helpers are included. This is deliberately
**not** a claim of whole-app coverage. A negative control proves an uncovered
branch fails the coverage mechanism. A separate fail-closed LCOV inventory now
requires every selected critical backend source and the frontend origin source
to be present; high percentages cannot hide an omitted source.

New `test-*.mjs` and `*.test.mjs` unit files are discovered automatically.
Database tests use `.integration.test.mjs`; tests that read extension output/source
are explicit local source-contract checks, not pure unit tests; the running-app
HTTP suite is explicitly separate. `.e2e.test.*` cases are excluded from unit
coverage and must be added to the full check/CI runner when introduced. Missing
unit discovery fails rather than returning green. Lint rejects focused, skipped,
and TODO test calls and negative-control tests prove all four size budgets.
Never quarantine a flaky test silently.

## Risk matrix

| Business invariant                                                                           | Automated evidence                                                   |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| One pixel GET creates one durable event; repeated loads remain distinct                      | Real router + isolated PostgreSQL                                    |
| HEAD, disabled tracking, unconfirmed web drafts, Gmail compose loads do not fabricate opens  | Real router + PostgreSQL                                             |
| Clicks and replies do not imply pixel loads                                                  | Router/database contracts + reply unit cases                         |
| Scanner/proxy signals are honestly labeled                                                   | Real router + persisted source fields                                |
| Pixel insert failures are observable even when an image is returned                          | Real router + injected database failure                              |
| Tracking outcomes and failures retain request IDs without exposing tracking tokens           | Real Pino HTTP middleware + correlated PostgreSQL route checks       |
| No orphan events/links; deletion cascades correctly                                          | PostgreSQL foreign keys and cascade checks                           |
| Tokens, native compose identity, reply fingerprints remain unique                            | PostgreSQL uniqueness checks                                         |
| Recipient/service matching uses real message headers                                         | Native verification and reply matching fixtures                      |
| Production/preview tokens cannot cross environments                                          | Origin tests, deterministic property cases, extension contract tests |
| Extension context loss cannot corrupt or send a draft                                        | JSDOM runs of the actual extension scripts                           |
| Polling does not overwrite edits; forms reset on record changes                              | React component tests                                                |
| Anonymous clients cannot mutate account data                                                 | Local HTTP suite against the running application                     |
| A failed check actually stops a build                                                        | Negative controls execute the real configured build commands         |
| Database columns and public JSON fields preserve distinct casing conventions                 | Drizzle/OpenAPI casing contract checks                               |
| System metrics are server-authorized and aggregate-only; login observations are deduplicated | Clerk-mocked API tests with isolated PostgreSQL                      |

## Fixture safety and determinism

Unit logic has no external services. Use fixed timestamps and minimal realistic
fixtures. Property cases enumerate a fixed domain, not random network inputs.
Database fixture IDs are deterministic; only the isolation schema name is random
to prevent two test processes colliding.

The integration process generates DDL from the current Drizzle source, sets its
own PostgreSQL pool's search path to a unique `glyph_test_*` schema, retargets
generated foreign-key references to that schema, and drops only that schema in
teardown. It does **not** migrate or write customer tables, call Gmail, send
emails, or request real customer pixels. Setup failure fails closed. Running the
integration command in NODE_ENV=production is prohibited. A killed process may
leave a test schema; do not broaden teardown into deleting arbitrary schemas.

Never substitute an in-memory fake for a database contract. Log assertions prove
the outcome is emitted and do not include pixel tokens or recipient addresses.
Keep returned GIF responses distinct from evidence that an event was committed.

## Release discipline and measurement

For every discovered bug, reproduce it with a failing focused test, then fix it
and retain the case. Run the appropriate level once per coherent change.
Browser testing is reserved for changed high-risk journeys or explicit browser
verification, not every refactor.

The goal “less than 1% regression” needs a denominator and observations. Track
**releases with at least one confirmed regression / observed releases**, with a
consistent observation window (recommended: 7 days after release). Record release
date, affected invariant, detection method, severity and regression test added.
Do not substitute test pass percentage or code coverage for this release rate.
There is no historical release series here, so the current regression rate is
**unknown**, not <1%. Even zero failures over a small sample is not proof.

Remaining integration evidence that local simulation cannot supply: Google’s
actual recipient image proxy fetching a newly sent pixel, real Chrome/Edge
extension lifecycle behavior, real provider replies reaching the connected Gmail
mailbox, and notification delivery across browser/server restarts. Use controlled
test mailboxes for those release smoke checks; do not manufacture customer opens.

## Running smoke against a published release

Use `pnpm check:smoke https://YOUR-PUBLISHED-ORIGIN` with the current URL returned
by publishing metadata. Remote targets must use HTTPS, without credentials,
query strings or subpaths. The default is the local proxy on port 80.

This command checks anonymous GETs and, for HTTPS documents, HEADs. It also sends
unauthenticated POST/PATCH denial probes with synthetic missing message/company
identifiers and invalid credentials; they must return 401. It performs no
authorized customer writes and does not authorize any live send. It uses
deliberately invalid tracking
tokens, so it cannot create customer engagement or follow a customer link. It
checks bounded PostgreSQL/critical-table readiness, HTML policies, the reachable
local JavaScript/CSS dependency graph, and extension ZIP integrity, not JavaScript
execution, sign-in, user isolation after sign-in, every schema column, Gmail
authorization,
notification delivery or valid-token persistence.
An HTML fallback for a missing asset/ZIP fails. An account-read 200 or redirect
fails even when its result appears empty. Do not relax those assertions to make
an older published release appear healthy.

See [smoke and server-health audit](smoke-health-audit.md) for the current evidence
and the distinction between liveness, readiness and a successful user journey.

## Operational recovery and release observation

The integration gate now also runs real-child-process shutdown and recovery
contracts with isolated PostgreSQL schemas. Readiness has fake-clock timeout,
late-client cleanup and waiter-coalescing tests, and is required in the
critical-source coverage inventory. Actual extension background runtimes are
recreated with persisted storage to verify notification cursor recovery without
claiming real Chrome/OS delivery.

Startup smoke waits up to 15 seconds for actual `ready` JSON before running its
unchanged strict readiness/security assertions. A persistent 503 still fails;
liveness alone never establishes database readiness. The readiness probe keeps
its one-second total deadline and schema semantics. Failure diagnostics expose
only acquisition/relation/integrity stage, bounded reason and duration, with a
30-second log throttle; raw database errors and catalog details remain private.

The Salesforce report browser regression is part of `check:integration` and the
reviewed suite inventory. It uses Chromium, the actual sequence detail UI,
generated HTTP client and real isolated PostgreSQL routes. Only the Clerk
boundary and provider network are mocked in test fixtures; no authentication
bypass ships in the app. It asserts successful recipient/copy review,
enrollment persistence after reload, and zero committed contacts/enrollments
after report membership changes. It is not evidence of live Clerk sign-in or
Salesforce authorization. Vite's test dependency cache must be separate from the
running app, and every browser request is intercepted to avoid external traffic.
The opt-in [Salesforce connection acceptance command](salesforce-activity.md)
is separate from public smoke and default CI, never creates records or sends
mail, and must never report disabled/deferred verification as successful.

The frontend JSDOM suite uses one worker, matching the bounded service-test
runner. Dedicated and release gates can share a sandbox; letting each UI
invocation spawn its own pool caused worker-start failures and unrelated test
timeouts during full validation. Keep assertions, isolation and test deadlines
unchanged when controlling this resource use.

Scheduled external smoke and explicit seven-day release observation commands are
documented in [the operations runbook](operations-runbook.md). A workflow file is
not evidence a scheduler is active; a recorded publication is not a completed
regression observation. Live Gmail evidence remains separately permission-gated.

Shared signed-in business views must retain the two-account/anonymous and
read-only transaction checks in [the shared-record contract](shared-records.md).
Disposable integration schemas reset their business records between tests so
shared directories never accidentally depend on earlier test accounts.

## Anthropic skill library

`pnpm check:anthropic-skills` verifies the complete pinned source tree, all 88
skill entries, source hashes and local references without network access.
`anthropic-skills.integration.test.mjs` runs with a mocked model provider and an
isolated PostgreSQL schema; retain owner isolation, stale-run recovery,
provider-failure persistence, one transient retry, run throttling,
authentication/origin denial, prompt-injection handling and the
no-tools/missing-capability boundaries. The Glyph UI suite must retain namespace
collision, input guidance, user-supplied-text submission and restored history
coverage.
These tests never make a live Anthropic request, enable connectors, or apply
schema changes.
