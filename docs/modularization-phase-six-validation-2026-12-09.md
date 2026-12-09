# Phase 6 — Validation and contract ownership

**Status:** The validation ownership exit gates and Gmail/Calendar suite
follow-up passed on 2026-12-09.

## Changes

The former 699-line quality-gate suite is now split by invariant:

- `scripts/source-policy.integration.test.mjs` covers source ownership,
  complexity, test-layer budgets, skipped-test detection, and coverage policy.
- `scripts/runner-discovery.integration.test.mjs` covers bidirectional suite
  discovery and fail-fast runner behavior.
- `scripts/quality-gates.integration.test.mjs` covers release-chain,
  extension-package, and artifact-build failure propagation.

Shared test setup lives in `scripts/quality-gate-test-helpers.mjs`. The
`test:gates` runner executes all three files sequentially. Its existing 30
regression/control cases remain present, and the reviewed runner inventory now
lists every file. `pnpm check:composer` confirms filesystem suites and the
documented runner inventory still agree.

Independent Gmail and Salesforce connector transport tests remain separate
service suites. The Vitest service runner still discovers and runs them alongside
the other required service suites.

## Gmail/Calendar suite ownership follow-up

The former combined Gmail/Calendar OAuth integration suite is now split by
provider responsibility:

- `scripts/tests/gmail-oauth.integration.test.mjs` retains personal Gmail
  authorization, mailbox ownership, native-send reconciliation, read budgets,
  reply scans, and lifecycle tests.
- `scripts/tests/calendar-availability-booking.integration.test.mjs` owns
  Calendar consent, availability, explicit booking, event recovery, and
  confirmation delivery.
- `scripts/tests/helpers/google-service-fixture.mjs` provides the shared
  isolated PostgreSQL and Google network-boundary fixture. Each suite creates
  its own fixture instance and lifecycle.

All 53 tests passed in a focused isolated-database run, and the reviewed
composer/service inventory discovers both suites. This extraction changes test
ownership only; it does not change application behavior, OAuth scopes, provider
access, or booking side effects.

## Overlap and orchestration decision

The focused `pnpm check:mcp` runner executes 10 Node tests and 24 Vitest tests.
All four MCP Vitest files are also part of the 47-file service integration
runner, while the three MCP Node test files are already included in the fast
quality checks. Running both aggregate and focused commands therefore executes
the same 34 cases twice; the focused command took 42.9 seconds in this run.

The dedicated runner remains useful for isolated MCP changes, and the aggregate
chain remains fail-fast. No runner order, gate, or failure-propagation behavior
was removed or relaxed. The standalone `composer`, `quality`, and
`database-contracts` workflows also invoke suites that are included in the
release chain when run separately; they remain available as focused validation
entry points.

## API-contract decision

`lib/api-spec/openapi.yaml` contains 3,993 lines and 101 operation IDs. The
existing Orval configuration already generates split React Query and Zod
outputs. This phase found no measured maintenance or execution problem that
would justify fragmenting the OpenAPI document or separating its parser and
configuration further. No OpenAPI operation, URL, export, query key, public
schema, or generated client changed.

## Original Phase 6 validation

The full `pnpm check:all` chain passed before the Gmail/Calendar suite
ownership follow-up:

- Fast checks included 792 unit checks, 147 contract checks, 421 UI tests across
  68 files, and all 30 quality-gate regression/control tests.
- Database and service integration included 61 database checks, the alert
  queue check, 684 tests across all 47 service files, and 13 process-lifecycle
  tests.
- The fresh runtime harness passed 564 checks, including authenticated API
  contracts, compiled-web checks, and smoke checks.

Focused `pnpm check:mcp`, `pnpm check:composer`, `pnpm check:gates`, ESLint, and
Prettier checks also passed. The restored MCP OAuth test file matches its
tracked source byte-for-byte, and its focused suite passed.

No speed improvement is claimed. The quality-gate Node test duration was
67.3 seconds before and 75.6 seconds after the split in these runs; the split
adds runner startup overhead, and the overall change did not improve validation
time. The goal was clearer test ownership while preserving the blocking gates.

The focused Gmail/Calendar split is not a latency benchmark and makes no
validation-speed claim.

## Gmail/Calendar follow-up validation

After the extraction, `pnpm check:integration` passed all 684 service tests
across 48 files and all 13 process-lifecycle tests. The 53 focused Gmail and
Calendar cases also passed. A title comparison confirmed that all 50 original
test registration titles remain represented across the split suites.

`pnpm check:composer`, `pnpm check:gates` (30 regression/control tests),
`pnpm check:docs`, targeted ESLint, and Prettier checks passed. Google provider
traffic remained mocked at the network boundary, and database tests used
isolated schemas.
