---
name: Quality-tooling checks
description: Non-obvious dependency-graph and formatter behavior encountered during audits
---

Audit the complete dependency graph after adding quality tools, not only production dependencies or the first vulnerable parent.

**Why:** Current lint tooling brought the same vulnerable transitive glob matcher through multiple independent parents. Fixing one parent-specific edge left an advisory through another edge.

**How to apply:** Prefer supported parent updates. If the latest parents still require a vulnerable version, constrain an override to the affected version range, verify the affected tool still works, and rerun the audit across the complete graph. Do not broaden application-library versions unnecessarily.

Treat formatting verification separately from the formatting write command.

**Why:** Prettier 3.9.10 produced a non-idempotent first pass when expanding some formerly single-line fluent response chains. An immediate check still found three files; a second pass stabilized them.

**How to apply:** Require a clean repository-wide format check, not merely a successful format write or scoped source lint. API code generation and its chained typecheck do not verify the edited schema's formatting. Revisit the formatter caveat after upgrading Prettier rather than assuming an immediate mismatch proves concurrent edits.

A Node test that starts another independent `node --test` CLI must remove the inherited `NODE_TEST_CONTEXT` from that child's environment.

**Why:** The inherited test-worker context made a deliberately under-covered negative control exit successfully without normal discovery. Removing that internal flag made the same control correctly fail the coverage threshold.

**How to apply:** Preserve the rest of the child environment, clear only that worker flag when testing a fresh CLI, and assert both the nonzero status and the coverage failure reason. Do not assume a zero exit proves tests actually ran.

Selected-module Node coverage does not establish that every intended source was loaded.

**Why:** Coverage include patterns filter instrumented/loaded scripts; an unimported critical source can disappear from the denominator rather than contribute zero coverage.

**How to apply:** Preserve critical-source coverage when separating test layers. Require an independent expected-source inventory before claiming complete critical-module coverage; otherwise explicitly state the selected, loaded-source limitation.

Protect critical test-suite discovery separately from source coverage.

**Why:** A deleted or excluded composer suite can leave a broad test glob green even though a whole business boundary is no longer exercised.

**How to apply:** Require the actual configured runners to discover the critical suites, with negative controls for omission and gate propagation. Keep this inventory distinct from executing the suites; passing discovery alone is not behavioral evidence.

Protect discovery inventories against drift in both directions, and do not use
plain source-string presence as proof that a critical test is registered.

**Why:** Newly added dashboard/conversion suites ran without deletion protection,
and a booking-case string check could be satisfied by commented or dormant code.

**How to apply:** Reconcile actual test files with reviewed inventories as well
as reviewed files with runner discovery. Parse supported static registrations
for critical-case checks and fail explicitly when unsupported declaration styles
need review. Registration checks still do not prove execution or behavior.

When sharing Vitest hoisted mocks from a helper, declare the hoisted binding first and export it separately.

**Why:** Vitest 5 rejected an inline exported `vi.hoisted` variable before discovering any tests. A separate declaration and named export preserves mock hoisting across helper imports.

**How to apply:** Use `const edge = vi.hoisted(...); export { edge };` for shared external-boundary fixtures. Keep the mock itself test-only; never add a production identity-header bypass to simplify authorization tests.

After changing OpenAPI path structure, verify each generated operation URL and its parameter schema, not only whether code generation succeeds.

**Why:** A valid generation run can still bind mutations to a neighboring paged route, silently directing edits or deletes to the wrong endpoint.

**How to apply:** Inspect generated route builders for affected operations and confirm required path/query parameters match the intended API contract before accepting the generated client.

Frontend UI tests must explicitly select `NODE_ENV=test`, even when invoked by a production build's quality checks.

**Why:** Publishing passes `NODE_ENV=production` into build subprocesses. Vitest preserves that existing value, causing React's production exports to lack the test `act` implementation even though the same tests pass in the workspace.

**How to apply:** Keep test mode scoped to the test subprocess; do not change the actual application bundle's production mode. Verify publishing failures using the artifact's production command and configured build environment, not only the workspace release command.

Do not assume that killing a client process synchronously rolls back an SQL
statement already waiting inside PostgreSQL.

**Why:** A shutdown-deadline regression test intermittently saw a pixel event
commit after the child exited and its blocking table lock was released. Server-side
statement execution and disconnect detection can race.

**How to apply:** Test bounded shutdown and graceful draining separately.
Treat interrupted writes as uncertain and verify idempotent recovery; do not
promise rollback without an explicit transaction/cancellation guarantee.

Published Replit responses can carry the infrastructure-managed `GAESA` routing
cookie even when the application sets no cookies.

**Why:** Live pixel smoke failed an absolute no-Set-Cookie assertion. Replit's
documentation identifies GAESA as Google's routing cookie, not session data.

**How to apply:** Distinguish that exact infrastructure cookie from application
cookies in public-route smoke, and never include cookie values in diagnostics.

Negative file-exposure tests must place real synthetic forbidden files in the
served directory, not merely request paths whose files are absent.

**Why:** A live 404 can mean only that the current build lacks the file. It does
not prove the serving policy would refuse an accidentally packaged private file.

**How to apply:** Pair read-only live probes with isolated existing-file fixtures
and public-resource success controls before claiming a file-exposure boundary.

Do not assume every Node/web global exists in the external execution sandbox.

**Why:** Its impure runtime provided `fetch` but not `AbortSignal`; using
`AbortSignal.timeout` made every probe fail before a network request was sent.

**How to apply:** Check required runtime capabilities before batching probes,
use supported request-budget mechanisms, and distinguish probe-tool failures
from application or network failures.

Database-backed tests must establish an isolated schema before seeding or
mutating anything, even when every identifier is synthetic.

**Why:** A legacy persistence suite used ordinary application tables and
physical row deletion for cleanup. Synthetic IDs alone do not protect shared
development data or respect retained-state policies.

**How to apply:** Use disposable, schema-scoped fixtures and teardown. Never
rely on owner filters as the only test isolation boundary, and never run fixture
DDL against production.

Runtime smoke evidence must be tied to the code revision being released.

**Why:** A running Preview can serve an older process or different serving
behavior than the fresh production web bundle; passing requests against it can
miss a release-only regression.

**How to apply:** Keep existing-workspace smoke distinct from isolated
fresh-build delivery verification. Preserve real authentication, and fail
explicitly when required test credentials are unavailable rather than mocking
identity to make a release gate green.

Do not retain obsolete production helpers solely because tests still import them.

**Why:** An accurate in-memory presentation test exercised a facade the app no
longer called, while actual message signal totals came from SQL. Its passing
assertions were not evidence for the shipped aggregation boundary.

**How to apply:** Trace production callers when auditing tested-only exports.
Move identity, attribution and scanner-exclusion assertions to the actual
service/query boundary before removing the obsolete helper. Preserve public
library, CLI, manifest and compatibility entrypoints even without app imports.

When a provider gains durable shared quota enforcement, upgrade network-only
mock suites to disposable database fixtures rather than bypassing the gate.

**Why:** Mocking the upstream connector does not isolate the database used by a
shared provider budget. Skipping persistence under test would hide cross-caller,
restart and recovery-probe failures.

**How to apply:** Keep the real quota-state implementation with mocked upstream
responses, establish an isolated schema before invoking the provider, and clean
up only that schema. Preserve separate uncertainty and idempotency assertions.

Shared ORM types require the same optional-peer resolution across workspaces,
not merely matching package versions in manifests.

**Why:** Adding the Anthropic SDK introduced an optional telemetry peer context.
The filtered install updated the lockfile for several workspaces but left some
workspace links on the old context, yielding incompatible private ORM types.
Rebuilding TypeScript alone could not reconcile those different module identities.

**How to apply:** When shared private-class types unexpectedly diverge after a
dependency change, compare resolved workspace dependency identities before
rewriting types or weakening checks. Align installation with the complete lockfile.

Browser fixtures that start their own Vite server must not share its dependency
cache with the running app, even when both use the same application root.

**Why:** Concurrent fixture and managed dev-server optimization produced duplicate
React instances and invalid-hook failures, obscuring the actual enrollment
boundary. Sharing a root is not evidence that their optimizer configurations match.

**How to apply:** Give each isolated browser harness a temporary dependency cache
and deduplicate React and context-bearing libraries. Keep synthetic authentication
inside test fixtures; never add identity-header shortcuts to the shipped app.

Do not combine Vitest `list --json` with positional test-file filters.

**Why:** Vitest interpreted the first positional path as the JSON output target
and replaced that tracked test file during a discovery-overlap probe. The file
was restored byte-for-byte from the tracked source before validation.

**How to apply:** Run `vitest list --filesOnly --json` without positional filters,
then filter the returned file list in memory. If a filtered JSON listing is
needed, use a documented output option with a temporary output path; never
target a source file.

Independent validation workflows multiply test concurrency; a sequential shell
command does not bound the worker pools started inside it.

**Why:** Completion validation launched aggregate release checks alongside their
narrower quality, integration and UI gates. Unrelated setup/worker timeouts
appeared and the validation connection was lost. The frontend suite passed with
a bounded worker pool without changing assertions or test deadlines.

**How to apply:** Bound JSDOM/service workers and account for overlapping
aggregate and component gates before interpreting broad timeouts as application
regressions. Do not weaken assertions or extend security deadlines to compensate
for worker startup failures.
