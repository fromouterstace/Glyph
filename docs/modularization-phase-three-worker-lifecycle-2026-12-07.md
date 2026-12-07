# Phase 3 — Worker lifecycle and side-effect boundaries

**Completed:** 2026-12-07  
**Scope:** R05 and R13  
**Prerequisite:** Phases 0–2

## Changes

- Replaced ten independent process-level stop variables with one typed registry
  containing the existing production worker starters in their original
  registration order. Duplicate starts and stops are idempotent; a partial
  startup failure stops every worker that already started.
- The production server runtime starts workers only after the HTTP listener is
  ready. On SIGTERM or SIGINT it stops worker scheduling immediately, before
  closing the HTTP listener, then drains accepted requests and closes shared
  dependencies under the existing shutdown deadline.
- The isolated process harness now uses the same server runtime and production
  worker registry, with safe test-only worker starters. It verifies all ten
  registrations, ordering, duplicate operations, no scheduled ticks after stop,
  and completion of an already-running database-backed request during shutdown.
- R13 review found the sequence and calendar flows already have explicit phase
  helpers and typed payload/outcome boundaries. Sequence history/reply checks
  precede draft preparation and submission; calendar event creation uses a stable
  event identity and exact recovery lookup. No extra wrapper or generic callback
  pipeline was introduced because no unclear ownership seam remained.

## Preserved behavior

- Worker-specific production/Preview eligibility and polling intervals remain in
  the original worker functions; the registry preserves the previous start and
  stop order.
- Sequence reply rechecks, immutable steps, lease/claim fencing, latest Salesforce
  CRM checkpoint propagation, and uncertain-send holds.
- Idempotent Calendar event recovery, booking confirmation and conversion
  claims, provider-specific retry policy, and consent checks.
- No database schema changes, provider configuration changes, live Gmail/Google/
  Slack/Salesforce requests or email sends.

## Validation evidence

- `pnpm check` — passed, including lint, formatting, type checks, 411 UI tests,
  documentation and quality-gate checks.
- `pnpm --filter @workspace/api-server run build:artifact` — passed.
- `pnpm check:http` — passed, 556 isolated HTTP contract tests.
- Process suite — 13 tests passed, including real isolated-schema HTTP drain and
  shutdown-deadline tests through the production runtime composition.
- Focused side-effect suites — 189 tests passed across Gmail OAuth/booking,
  sequences, individualized sequences, Salesforce CRM mirroring, Lead status,
  and Salesforce activity delivery.
- `pnpm check:structure` — 747 modules scanned, 213 API source files reachable,
  zero production value-import cycles.
- `pnpm check:docs` — passed after adding this report and updating the roadmap.

## Shutdown and evidence limits

The registry stops future scheduling but does not cancel or await in-flight
provider calls. Existing worker claims, leases, checkpoints and uncertainty
handling remain responsible for recovery; the managed server's existing deadline
still bounds process shutdown. The process harness uses fake workers and an
isolated database, so it does not prove live provider delivery or that every
in-flight provider request finishes before shutdown.
