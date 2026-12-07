# End-to-end modularization and refactor audit

Date: 2026-12-06, America/Los_Angeles. Source baseline: `2706c3d`.
Runtime source was unchanged from the audit's starting revision `b43c62e`;
the intervening documentation-only changes were preserved.

## Scope and limits

This is a static architecture audit, not a security certification, a functional
browser E2E run, or permission to start a broad refactor. No application code,
schema, provider configuration, customer records or sending behavior was changed.
Existing documentation edits were preserved.

The inventory covered the API, React frontend, production web serving, Gmail
extension, workspace packages, OpenAPI/code generation, database schemas,
background workers, test fixtures and validation commands. High-coupling and
large-file findings below received focused source inspection. This does not
claim that every line was manually reviewed or every runtime journey exercised.

Evidence collected:

- `pnpm check:complexity`: 728 files, 8,847 functions, maximum modified
  cyclomatic complexity 12, zero functions above 12.
- `pnpm check:structure`: 729 modules scanned; 172 frontend and 196 API source
  files reachable from the check's app/test/config roots. This is not proof
  that every export is needed by the shipped application.
- A TypeScript-AST import graph used project compiler resolution, including
  aliases, static re-exports and literal dynamic imports. It inspected 377
  tracked handwritten runtime files: 196 API, 172 frontend, two production
  web-server files and seven extension scripts.
- Those files had 1,263 resolved outgoing edges to inspected workspace sources;
  1,170 remained after removing explicitly type-only dependencies.
- Three strongly connected groups appeared with type edges included.
  **None remained in the value-import graph.** They are layering opportunities,
  not demonstrated runtime circular-initialization bugs.
- Generated clients, built output, dependencies, nonliteral module loading and
  extension cross-script globals were not treated as ordinary graph edges.
  The extension's manifest ordering and DOM integration require separate tests.
- No full test suite, provider call, OAuth grant, live send, benchmark or
  production mutation was performed for this audit.

File sizes below are physical lines including comments/blanks, not violations
of the existing function-size policy. Import counts are distinct direct
source-module importers/dependencies, not transitive dependencies or bundle sizes.

## Executive conclusion

Glyph is already substantially modular: domain-specific routers, provider
adapters, owner-scoped transactions, pure policy modules, generated API contracts,
separate read/write paths and a broad regression inventory exist. A rewrite,
microservice split or new global repository/queue framework is not justified.

The highest-value work is **incremental extraction at existing seams**:

1. Split the remaining mailbox-router responsibilities without changing guards.
2. Extract integrity contract types/base data from their aggregation module.
3. Give Salesforce quota/storage a lower-level boundary independent of CRM pages.
4. Separate extension DOM adaptation from draft preparation and lifecycle.
5. Narrow frontend state/cache responsibilities and test worker orchestration.

## Prioritized opportunities

Priority means maintainability payoff, not a confirmed production incident.
P1 should be considered first; P2 is useful when working in that feature;
P3 is conditional and should require a concrete need.

### R01 — Mailbox router and inline persistence — P1

**Evidence:** `artifacts/api-server/src/routes/glyph.ts` is 651 lines with
23 resolved workspace dependencies. It contains the mailbox guard at line 145,
message reads at 186+, draft create/edit/archive at 293+, send reconciliation
and submission at 424–525, activity at 527+, settings at 557+, connection status
at 607+, and child-router mounting at 647+.

**Opportunity:** Keep a small guarded mailbox composition root; extract message
queries, draft mutations, send/reconciliation, activity and settings into
feature handlers/services. Move transaction bodies out of HTTP handlers where
that improves reuse, while retaining atomic attachment/link synchronization.

**Risk/acceptance:** High blast radius. Preserve exact paths/methods/statuses,
owner context, retained-state deletion, same-origin and mailbox checks,
HEAD/OPTIONS behavior and uncertain-send handling. Test child routers in
isolation; a preceding sibling router is not an authorization boundary.
Use owner-isolation, web-reply, rich-composer, attachment, send and HTTP suites.

### R02 — Database integrity types and aggregation — P1

**Evidence:** `artifacts/api-server/src/lib/database-integrity-contract.ts`
is 998 lines. Types are declared at lines 48, 452 and other section boundaries;
check/key/index/reference arrays start at 90, 466, 571 and 840. Nine domain
integrity modules import its types while the aggregator imports their values,
forming one ten-module type-inclusive dependency group.

**Opportunity:** Put shared contract types in a dependency-free leaf module.
Separate base message/settings definitions from domain definitions, leaving an
explicit aggregation module and existing public exports as a compatibility seam.

**Risk/acceptance:** Do not regenerate the evidence oracle directly from the
same schema it is supposed to check, normalize arbitrary SQL, or change accepted
catalog semantics. Preserve every check/key/reference/index and reviewed
equivalence. Run semantic integrity, readiness, schema-review and process tests.
A type cycle is not a runtime defect; the benefit is ownership and reviewability.

### R03 — Salesforce quota/persistence layering — P1

**Evidence:** `salesforce-provider.ts` has 27 direct module importers
(25 value importers). It imports `salesforce-quota.ts`, which imports
`withCrmSyncTransaction` from `salesforce-crm-store.ts:14`. That store imports
CRM provider types, while CRM provider/metadata depend on transport, producing
a five-module type-inclusive group. No value-import cycle was found.

**Opportunity:** Extract the narrow transaction/capability/advisory-lock boundary
and shared identity types below transport, quota state and CRM scan storage.
Keep query-page types separate from general connector quota persistence.
Separate transport/error classification from activity-specific target matching
and Task creation currently also exported by the provider.

**Risk/acceptance:** Preserve the exact lock order, capability setting, durable
hold ownership, recovery-probe fencing, principal-specific metadata cache and
relative `/services/` path validation. Never add automatic write retries.
Use quota, installed-SDK, CRM mirror, field, activity and connection-check suites.
Changing storage tables is not necessary for this extraction.

### R04 — Gmail extension content script — P1

**Evidence:** `extensions/glyph-gmail/gmail.js` is 847 lines, with recipient
parsing at 133–204, snapshots at 239+, tracking preparation at 398–523,
compose-root/toolbar logic at 523–627, attachment of behavior at 627+,
scanning at 762+, and observer/disposal at 807–847.

**Opportunity:** Extract pure recipient/snapshot helpers, a Gmail DOM adapter,
draft preparation/recovery, and observer/listener lifecycle management.
Preserve the existing content-script entrypoint and explicit composition order;
use the current build/manifest contract rather than assuming ES modules work
directly in every content-script context.

**Risk/acceptance:** This is not a cosmetic file move. Preserve Gmail-native
Send/Undo, multiple compose windows, Gemini/helper-editor exclusion, Bcc roles,
per-draft identities, no duplicate Glyph insertion, invalidated-extension
recovery and draft-safe disposal. Use extension DOM/background/package suites;
mocked DOM tests do not establish real Chrome/Gmail acceptance.

### R05 — Production worker startup/shutdown — P1

**Evidence:** `artifacts/api-server/src/index.ts` maintains ten separate worker
stop handles and starts them in the server `listening` callback at line 61.
The process fixture starts `src/app.ts` through `process-worker.mjs`, not the
production `index.ts` worker composition.

**Opportunity:** Introduce a small typed lifecycle registry with explicit
start/stop ordering, production eligibility and bounded shutdown contracts.
Add an isolated orchestration test proving that registered workers start once,
stop once, and cannot schedule more work after shutdown begins.

**Risk/acceptance:** Existing process tests are valuable but do not by themselves
prove the complete production worker registry. Do not replace all jobs with one
generic queue or invent a resend policy. Preserve each job's lease, uncertainty,
consent, quota and preview behavior. A drain API needs explicit in-flight and
deadline semantics before implementation; this audit did not reproduce lost work.

### R06 — Composer controller versus view — P2

**Evidence:** `compose-dialog.tsx` is 593 lines and has 18 resolved dependencies.
`useComposeSession` begins at 118; the view at 295. Its model coordinates draft
identity, recipients, files/removals, fields, calendar insertion, confirmation,
save/send and error state. Existing separate composer helpers already exist.

**Opportunity:** Extract the session controller into a focused hook/module,
then separate attachment and review sections from presentation. Consider a
typed reducer only where it makes invalid state transitions harder to express.

**Risk/acceptance:** Preserve edits during background refresh, identity-keyed
reset, attachment generations, confirmation invalidation after edits, subject/
body consistency, actual sender identity, Bcc roles and one-shot submission.
Do not move all state into a global store just to shorten this file.

### R07 — Audience selection and enrollment state — P2

**Evidence:** `salesforce-sequence-picker.tsx` is 562 lines;
`salesforce-report-enrollment-state.ts` is 400 lines and mixes pure page/
fingerprint policy, queries, selection, review and mutation handlers.
The creation wizard already has separate Lead/report hooks and view components.

**Opportunity:** Extract reusable pure selection identity/eligibility/paging
policies and separate controllers from render sections. Reuse existing seams
instead of creating a second audience framework.

**Risk/acceptance:** Lead-only creation, individual cohorts and existing-sequence
Lead/Contact report enrollment have different limits and capabilities.
Do not merge them into one universal picker. Preserve 15/18-character IDs,
org/user/fingerprint fencing, cross-page selection, copy-review invalidation,
partial-result refusal and fresh membership/opt-out checks at enrollment.

### R08 — Individual draft review and approval — P2

**Evidence:** `individual-review.tsx` is 535 lines; its controller begins at 80,
with header, step cards, message view and approval controls later in the file.
`individual-sequence-review.ts` is 385 lines and mixes read/edit/approval work,
with approval at 272+. Dedicated policy/schedule/intake modules already exist.

**Opportunity:** Separate review form/model, research display, schedule/copy
editing and approval presentation. Separate backend read projections from edit
commands and the approval orchestration, retaining the existing owner/reviewer
entry checks and transaction boundaries.

**Risk/acceptance:** Frozen revisions, per-draft approval, exact selected Leads,
source identity and calendar/timezone rules are safety boundaries. Never turn
CSV repair, staging or bulk scheduling into approval or send authorization.
Keep partial bulk-approval outcomes visible and never replay uncertain requests.

### R09 — Shared frontend utility ownership — P2

**Evidence:** `artifacts/glyph/src/lib/glyph.ts` is small, not a giant module,
but has 69 direct value importers. It combines base-path configuration,
Clerk/session health, polling, query invalidation, error presentation and dates.
`errorText` has a Gmail-specific generic 403 fallback at 60+.

**Opportunity:** Extract pure formatting, path configuration, session/poll hooks,
error presentation and domain cache invalidators. Retain temporary re-exports
to avoid one large consumer rewrite.

**Risk/acceptance:** High fan-in is not proof of poor performance. Tree shaking
and the existing bundle gates matter. Preserve account-change cache clearing
and session-rejection polling stops. Any change to the 403 fallback is a behavior
change requiring domain-specific tests, not an incidental move-only refactor.

### R10 — App composition and route registry — P2

**Evidence:** `artifacts/glyph/src/App.tsx` is 392 lines, with 29 resolved
dependencies. It owns lazy route composition, auth/cache integration and bridge
wiring; account/session cache behavior appears around 198–210.

**Opportunity:** Separate route declarations, provider composition and the
authenticated-session/cache bridge into explicit modules. Preserve lazy imports
and the current base-path semantics.

**Risk/acceptance:** A central composition root naturally has high fan-out.
Do not hide it in multiple barrel files or move query clients into feature
modules. Test sign-in walls, account switching, public routes, extension bridge
and route chunk budgets.

### R11 — Rich editor and calendar interfaces — P2

**Evidence:** `rich-email-editor.tsx` is 558 lines, mixing normalization,
extensions, editor state, insertion and toolbar groups. Calendar availability
is 547 lines; the public booking page is 435 lines.

**Opportunity:** Move editor configuration/pure content helpers and toolbar
groups behind a narrow editor interface. Separate calendar settings/auth,
availability selection and public booking presentation/controllers.

**Risk/acceptance:** Preserve rich/plain round trips, safe links, selection and
insertion behavior. Keep organizer preferences distinct from recipient Pacific
display; do not silently change timezones/DST or turn GET into booking.
Existing smaller core/helper modules should be reused rather than duplicated.

### R12 — Gmail transport and OAuth context boundaries — P2

**Evidence:** `gmail.ts` combines legacy shared-connector identity/cache behavior,
personal-mailbox delegation and transport; `gmail-oauth.ts` is 438 lines and
`gmail-oauth-transport.ts` 319. Several parser/display files already separate
pure behavior. Parser/display have a type-only dependency cycle.

**Opportunity:** Isolate shared connector compatibility behind an adapter and
keep mailbox context, transport and OAuth state transitions explicit. Move
shared MIME payload types into a leaf module if it clarifies the parser seam.

**Risk/acceptance:** Do not drop the compatibility adapter as “dead” without
verified usage/authorization evidence. Never allow a personal disconnect to
fall back to a shared mailbox. Preserve generation-bound caches, verified
sender identity, PKCE/single-use state, encryption and provider read budgets.

### R13 — Calendar/sequence side-effect orchestration — P2, high execution risk

**Evidence:** `calendar-booking.ts` is 492 lines; `sequence-dispatch.ts` is
329 lines with 13 resolved dependencies. Dispatch already has named phases for
history, reply checking, message creation and submission.

**Opportunity:** Improve explicit phase inputs/outcomes and narrowly extract
projections/preparation from orchestration when changing these features.
The existing phase separation is a strength; more helpers are not automatically
better. Use typed outcomes rather than a generic callback pipeline.

**Risk/acceptance:** Carry the latest durable claim/checkpoint through failure
handlers. External effects survive database rollback. Preserve deterministic
calendar event recovery, reply rechecks, source eligibility, lease fencing,
stable Message-ID and no replay of uncertain sends or Salesforce conversions.

### R14 — Test fixture and suite organization — P2

**Evidence:** OAuth integration is 2,049 lines, individual sequences 1,388,
sequences 1,327, and Salesforce Leads 759. The shared service harness is already
only 130 lines; MCP's context helper is 395. Browser helpers use separate
provider and server harnesses.

**Opportunity:** Split large suites by business invariant—state/PKCE, refresh/
revocation, reviewer edits, approval, reply stopping, frozen copy—while sharing
small builders and provider scenario fixtures. Keep actual transport/SDK tests
separate from ordinary business-service mocks.

**Risk/acceptance:** File length alone does not make tests bad. Update reviewed
suite discovery bidirectionally and retain every denial/race/uncertainty case.
Do not remove assertions, leak fixtures across schemas, share Vite caches or
replace real authorization gates with test identity shortcuts.

### R15 — Validation orchestration and policy inventories — P2

**Evidence:** `.replit` has separate quality, integration, release, composer,
MCP and HTTP validators. Release invokes `check:all`, which repeats quality/
integration work also present in narrower validators. Prior observed validation
timeouts motivated bounded workers and a self-contained HTTP gate.
`scripts/lib/smoke-checks.mjs` is 476 lines.

**Opportunity:** Define nonoverlapping validation layers and a documented
aggregate entrypoint, with dependency-aware execution and retained checks.
Split smoke by protocol/security/asset concerns, but keep independent
success/failure propagation tests and explicit target ownership.

**Risk/acceptance:** Do not remove a gate to improve timing or replace independent
security oracles with production constants. Runtime verification must still
test fresh output with real Clerk auth and isolated PostgreSQL. Measure
elapsed time/resource contention before making speed claims; no new benchmark
was run here.

### R16 — Public integration policy and evidence consistency — P2

**Evidence:** The expected Salesforce organization appears in frontend sequence
configuration and the backend acceptance checker; host guidance is also in
provider errors. The canon records this boundary. Scope-limited MCP draft staging
and external research-job operations are separate from read-only data tools; the
MCP implementation enforces 240 tool/other and 120 connection/discovery requests
per minute per account, per process (`routes/glyph-mcp.ts:32–34`). The CRM canon's
Lead-status rule is now explicitly scoped to that workflow, distinguishing it
from separately governed Salesforce activity exports and calendar conversions.

**Opportunity:** Give nonsecret integration invariants a clearly owned typed
configuration/policy boundary. Reconcile concise summaries with the maintained
feature contracts and executable behavior; distinguish authorization, identity
pins, acceptance checks and evidence dates.

**Risk/acceptance:** Do not silently expand scopes, permissions or host behavior
while centralizing constants. Do not claim the opt-in My Domain acceptance
checker enforces a host check on every provider call. Do not rewrite dated
observations as present production guarantees.

### R17 — API schema/code generation and HTTP client — P3

**Evidence:** OpenAPI is 3,811 lines. Generated client output is 8,828 lines;
generated Zod output 3,152. Orval already uses `mode: 'split'`.
`custom-fetch.ts` is 391 lines and has module-global base URL/auth getter
configuration, request/body preparation, response parsing and typed errors.

**Opportunity:** Consider domain-owned OpenAPI fragments or tag-based generated
outputs only when contract review/navigation becomes a demonstrated bottleneck.
Separate pure request/response parsing from mutable client configuration if
multi-instance or test isolation needs justify it.

**Risk/acceptance:** Never hand-refactor generated output. Preserve public
exports, operation IDs, parameter/schema names, query keys, cancellation,
credential handling, FormData and empty/invalid response semantics. Regenerate
and verify operation URLs; a successful codegen run alone is insufficient.
Do not introduce SSR/client factories solely as speculative abstraction.

### R18 — Domain folders and internal APIs — P3

**Evidence:** API `src/lib` contains 167 top-level TypeScript files. Prefixes
already group domains, but imports cross Salesforce transport/CRM, sequences,
individual review and calendar conversion.

**Opportunity:** After R01–R03 establish leaf boundaries, consider feature
directories with small explicit internal/public interfaces and restrictions
against reverse dependencies. Avoid a repository-wide path rename first.

**Risk/acceptance:** Folders alone do not create architecture. Avoid circular
barrels and a new generic `utils` bucket. Keep routing, security capabilities,
test mocks, codegen and compiler-based reachability working during migration.

## End-to-end path review

| Area | Existing useful boundary | Refactor focus / preserved invariant |
| --- | --- | --- |
| Sign-in → private UI → API | Clerk, session health, independent server guards | R01/R09/R10; page visibility never authorizes API access |
| Web compose → save → send → reconciliation | Composer helpers and one-shot submission service | R01/R06/R13; exact saved contents and no uncertain replay |
| Gmail compose → bridge → prepare → Sent verification | Separate content/background/calendar scripts | R04/R12; native Gmail Send and draft identity remain authoritative |
| Pixel/click → persistence → activity | Public token routes and database-backed signal policies | Preserve separate public/authenticated routers and truthful signals |
| Gmail import/replies → conversations | Parser, metadata/header logic and owner-scoped queries | R12; references, not subject/name, and no fabricated historical opens |
| Salesforce mirror → directory → selection | Provider, metadata, mirror storage and saved UI | R03/R07/R16; shared quota, principal identity and fresh eligibility |
| Report → copy review → enrollment → send | Report service and reviewed enrollment controllers | R07/R08/R13; membership/fingerprint/revision and owner checks |
| Individual CSV → repair → stage → reviewer → approval | Distinct CSV policy/intake/review modules | R08/R14; copy preservation and review are not authorization shortcuts |
| Availability → public booking → confirmation/conversion | Public offer flow, idempotent event recovery and queues | R05/R11/R13; no side effect on GET, no blind external-write retry |
| Company → research queue → external claim → findings | Dedicated discovery/claims/policy/MCP modules | Already a useful separation; preserve worker-versus-Glyph ownership |
| Library/attachments → storage → preview | Private storage, generation pinning and inert previews | No major replacement justified; preserve shared-read/owner-write distinctions |
| Activity → email/Slack/Salesforce forwarding | Provider-specific consent and durable delivery state | R05; share lifecycle utilities only, not differing retry/uncertainty rules |
| Schema → readiness → release → serving | Reviewed schema history, semantic readiness and static allowlist | R02/R15/R17; retain independent checks and actual target ownership |

## Refactors not justified by this audit

- A full rewrite, microservices, a generic repository for all SQL, a global
  frontend store, or a universal provider/queue state machine.
- Editing generated clients, reviewed historical SQL, schema snapshots or
  customer data merely to reduce line counts.
- Treating the design sandbox's large template components as shipped Glyph
  bloat or deleting them under the app's reachability result.
- Unifying owner-private, shared-read, administrator and public-token guards.
- Deduplicating production safety logic with its independent test oracle.
- Raising complexity/coverage thresholds, weakening assertions, increasing
  security deadlines or stripping suites to make refactors pass.
- Claiming performance, lower API usage, live OAuth success or quantified
  regression reduction from smaller files alone.

## Recommended order and acceptance rules

Start with R02's leaf-type extraction as the smallest controlled seam, then
R03's transaction boundary and R01's router/service split. Schedule R04 and R05
as separate high-risk changes. Frontend extractions should be domain-sized,
starting with R09 or one controller, not all large components simultaneously.

For every accepted refactor: record the behavior being preserved; add a missing
characterization test before moving that behavior; retain compatibility exports
where useful; make a bounded change; run the affected unit/UI/service/HTTP
layers; and update discovery inventories. Preserve claim identity through
failure handling and verify denials/recovery as well as successful paths.

Production role/RLS activation, actual Salesforce-wide usage accounting, an
external research worker's availability and real-provider sign-in/authorization
remain operational or product work, not benefits delivered by modularization.
