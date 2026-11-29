# Regression protection audit — November 29, 2026

This is a dated audit of the maintained application, test discovery, smoke
oracles and release wiring. It does not claim zero defects, whole-app branch
coverage or a numerical probability of regression.

## Scope

Reviewed the checked-in quality/CI commands, actual frontend route declarations,
API route discovery, suite registries and configured runner discovery, selected
coverage policy, runtime and published-smoke implementations, critical-case
contracts, and existing follow-up work. The application code is unchanged by
this audit: changes are limited to test infrastructure, regression tests and
documentation.

The resulting inventory protects:

- 55 Node unit suites.
- All 49 maintained frontend suites and all 33 service integration suites.
- Nine dedicated runner definitions, including the gate tests themselves.
- 29 selected critical sources: 95% lines, 90% branches, 100% functions, plus an
  independent expected-source inventory. These are **not whole-app percentages**.
- 23 frontend smoke paths, 17 required lazy feature chunks and 105 private API
  method/path cases. Current HTTP execution expands these to 433 contracts.
- Modified function complexity at most 12 and test-body limits of
  50/100/150/200 lines. No threshold or identity boundary was relaxed.

## Confirmed gaps closed

| Finding | Protection added | Failure controls |
| --- | --- | --- |
| Five running suites were absent from the deletion/exclusion protection registry | Pinned dashboard customization, user-scoped preferences, overview-card customization, Salesforce Lead conversion and booking-conversion worker suites | The existing omission loop now rejects removal of each of the five |
| A future test could run once without being pinned, then disappear unnoticed | UI/service filesystem-to-review reconciliation, unit inventory completeness and dedicated root-suite review | Pure negative controls plus the real CLIs in disposable workspaces reject unreviewed UI, integration, contract and unit files |
| The gate-test runner was not itself in the dedicated-runner review inventory | Required `test:gates` retains the actual gate-test file | Runner-omission controls cover the additional boundary |
| Removing a stage or changing a chain to ignore failures could remove its own protection | Independent required, ordered stage inventories for the fast and complete quality chains, checked by both discovery preflight and unit tests | Remove every mandatory stage, reverse order, use OR/semicolon/pipe/background separators, or append `|| true`; real preflight also rejects omitted gate/runtime stages |
| The final runtime document check accepted error responses if security headers looked correct, followed redirects by default and lacked a request budget | Require HTTP 200, HTML MIME, no redirect header, manual redirect handling and a five-second signal before checking document security | Secured 302/404/500/503 responses, JSON, redirect headers and request rejection fail |
| Readiness/web-health smoke checked JSON bytes but not JSON MIME | Require JSON content type in addition to exact body and no-store semantics | Correct JSON bytes labeled as HTML fail for both endpoints |
| Critical booking-case inventory used string presence, which comments or dormant code could satisfy | Parse direct top-level static test registrations and require each critical booking prefix | Comments, quoted source, dormant functions, false branches, skipped/focused/todo calls, dynamic names and malformed syntax cannot impersonate protected cases |
| Complexity boundary fixtures did not distinguish the modified metric from classic switch counting | Add a many-case switch accepted only under the intended modified metric | Changing to classic counting adds an unexpected violation and fails the existing cross-scope fixture |

The runtime false-green was reproduced against the pre-audit implementation
with a fully synthetic secured HTTP 503 response and no network access. The
new controls reject the same class of response.

## Feature/risk map

This map distinguishes test layers rather than treating an HTML 200 or a
discovered filename as evidence that a workflow succeeded.

| Product boundary | Behavioral evidence and regression boundaries | Delivery/gate boundary |
| --- | --- | --- |
| Sign-in and session changes | Auth-form/gate/protected-page/session-recovery UI suites; Clerk-proxy and owner-isolation integration | Real-auth anonymous/forged-identity HTTP contracts; missing-key and production-parent runtime controls |
| Gmail connection, sender identity and sync | Gmail authorization/sync UI; OAuth, connector identity/failure and mailbox identity integration | Required runner discovery; protected route rejection; no test identity header in the real API |
| Gmail browser extension | Simulated Gmail DOM/background contracts: edits, stale responses, recipients, Calendar insertion, native Send and multiple compose windows | Rebuilt ZIP/source parity, archive structure, injected assets, checksums and secret-exposure checks |
| Web compose and replies | Rich editor, attachments, delivery, reply and form UI; MIME/recipient/origin unit contracts and owner-scoped service journeys | Critical selected-source coverage; send uncertainty and no blind resend assertions |
| Open/click/reply attribution | Pixel, reply matching, native verification, conversation evidence unit tests; tracking journey/owner-isolation integration | Public image/click behavior, HTTP GET/HEAD, forged identity and no-cookie/privacy controls |
| Sequences and report enrollment | Sequence/report picker UI and sequence/Salesforce report integration: explicit consent, 200-recipient bound, eligibility, permissions and contract payloads | Required files, protected routes and compiled sequence/detail chunks |
| Sequence A/B and threading | Variant consistency across steps, analytics caveats, inherited subject and per-recipient history tests in sequence suites | Discovery cannot silently lose the complete sequence suites |
| Salesforce personalization and fallbacks | Insert-field/copy-preview UI, personalization unit coverage, field-resolution service tests | Required critical source and suite inventories; no live Salesforce writes |
| Salesforce CRM mirror and Contacted updates | CRM directory/settings UI and mirror/Lead-status integration: paging, connection fencing, permissions and durable state | Required integration discovery and actual API authorization contracts |
| Booking and Salesforce conversion | Public booking/availability UI, OAuth booking/confirmation integration, Lead conversion and conversion queue worker suites | Critical-case registration inventory, protected Calendar routes and public booking smoke |
| Slack activity forwarding | Settings UI and alert-worker integration: consent, claims, role changes, uncertainty and rate limits | Read-only protected settings smoke; no real Slack posts |
| Signals/dashboard customization | Dashboard, preference and overview-card suites: visibility/order/layout, reset, unavailable storage and user separation | Newly pinned suites; dashboard chunk required in delivery smoke |
| Contacts, Companies and CRM | Directory/search/pagination/profile/navigation/form UI; owner-scoped SQL and company/contact service integration | Actual route/chunk inventory and private API method discovery |
| Library and private attachments | Reservation/PUT/finalize/retry and PDF lifecycle UI; storage-generation/owner/privacy integration | Protected library routes, PDF worker serving and critical upload suite discovery |
| Retention and owner/capability isolation | Retained-state, owner-context, database-integrity and owner-isolation integration | Raw-database access lint boundaries and SQL/history guards |
| Database readiness and shutdown | Isolated catalog, bounded readiness, idle-error recovery, blocked-write drain/deadline process tests | Distinct liveness/readiness JSON; complete integration chain ordering |
| Release serving and recovery | Document/asset/archive/health policy unit and contract tests | Fresh compiled runtime, real auth, deep links, lazy chunks, MIME, no-store and header checks |
| Guard integrity | Coverage-source/suite inventories, test-size/focus checks, actual CLI mutation controls and root-chain policy | Fail-closed normal fast and complete release paths |

## Reproducible verification

- Focused inventory/static-case/runtime/smoke tests: 193 passed before the final
  chain-policy controls were added.
- Chain-policy positive and omission/bypass controls: six tests passed.
- Script lint and actual configured suite discovery passed.
- Current fast-check stages passed lint, formatting, strict TypeScript,
  documentation/schema/source discovery, extension parity, 671 unit/coverage
  tests, 134 contracts and all 287 frontend tests.
- The first full-chain attempt stopped in the strengthened complexity fixture:
  its TypeScript annotation replacement also changed `switch(x)` into invalid
  syntax. The generator now annotates only function parameters and separately
  asserts that fixtures have no fatal parser errors. The changed gate stage
  was rerun: all 29 gate tests passed. Unchanged passing stages were not rerun.
- Fresh production runtime verification passed after that correction: API/web
  production builds, chunk/archive/assets/header gates, all 433 real-auth HTTP
  contracts and complete smoke including the hardened document probe.
- Final formatting and whitespace/diff verification passed. The added booking
  queue case registration check was also confirmed directly.
- Product and service test bodies were not changed. The immediately preceding
  full release run passed 453 service tests, 61 database contracts, the alert
  queue contract and 11 real-process contracts against this same product code.
  This audit rechecks their discovery/protection; it does not describe those
  unchanged service executions as newly rerun.

Use `pnpm check` for all fast checks and new guard regressions, and
`pnpm check:runtime` for a fresh production build, real-auth HTTP contracts and
complete delivery smoke. `pnpm check:all` additionally executes the isolated
database/service/process chain; it remains mandatory in the complete release
configuration.

## Remaining evidence limits and already tracked deeper work

- The Salesforce booking-conversion worker has four current integration cases,
  while the converter separately tests lost provider responses. That is not
  proof of competing worker drains, expired leases or process loss between
  provider acceptance and local receipt persistence. Follow-up work was proposed
  for that specific recovery matrix, using only fake Salesforce and isolated SQL.
- Sequence enrollment/dispatch have required behavioral integration tests but
  are outside the selected Node numeric source-coverage inventory. Follow-up work
  was proposed for independently measured service coverage and fail-closed
  expected-source/threshold controls without weakening existing budgets.
- Alert policy and delivery uncertainty have unit tests, and persisted queue
  eligibility has an isolated database contract. The queue already has separate
  work for actual email-alert worker restart/concurrent-process/acceptance-loss
  recovery. This audit does not claim that full crash matrix was added.
- Latest-schema and retained-state contracts are not the same as a populated
  previous-to-current diagnostics-schema upgrade rehearsal. That separate
  retained-history upgrade test is already tracked; no protected migrations
  or schema changes were performed here.
- Checked-in CI and scheduled published-smoke configuration are not proof that
  external credentials, GitHub required-status settings or scheduled jobs are
  currently operational. No external account controls were changed.
- Public smoke proves delivery and rejection boundaries, not a signed-in browser
  journey. Component tests plus isolated service tests do not prove the exact
  live Clerk/Gmail/Slack/Salesforce/Calendar integration.
- Static critical-case inventory accepts direct, top-level `test`/`it`
  registrations with literal titles. A move to generated or nested declarations
  requires explicit review rather than pretending source text proves execution.
- New test directories, formats or runner frameworks require extending the
  reviewed discovery model. Current convention coverage is not a claim about
  arbitrary future filenames.

No real emails, invitations, Slack notifications, Salesforce changes,
production writes, database migrations or publishing were performed.
