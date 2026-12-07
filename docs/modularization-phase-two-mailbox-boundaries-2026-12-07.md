# Phase 2 — Mailbox boundaries evidence

**Completed:** 2026-12-07  
**Scope:** R01 and remaining R12; justified R18 route moves  
**Prerequisite:** Phase 1 foundations

## Changes

- Kept the authenticated, same-origin, mailbox-aware guard in the owning Glyph
  router. Message queries, draft mutations, send/reconciliation, activity,
  settings and connection routes are mounted underneath that boundary.
- Added isolated router-boundary cases proving the owning Glyph router serves
  the extracted children without sibling registration and rejects anonymous,
  forged-identity and cross-origin writes before mailbox/provider access.
- Split message presentation/ownership reads and settings reads into focused
  services. Public route paths, HTTP methods, response schemas and status
  behavior were not intentionally changed; no OpenAPI changes or code generation
  were needed.
- Moved shared-connector identity, verified-owner checks, profile caching,
  read-gate handling and SDK proxy calls into an explicit legacy Gmail adapter.
  The owner-bound `gmail.ts` facade retains its exports and selects a personal
  grant first. A present but disconnected personal grant still cannot fall back
  to the legacy shared connector.
- Kept RFC Message-ID Sent reconciliation as a separate query helper. No write
  retry, schema migration, production data operation or live provider request
  was introduced.

## Preserved behavior

- Personal connection generation checks, mailbox identity fencing, OAuth token
  refresh locking and disconnect/reconnect invalidation.
- Legacy shared-connector access only for its existing verified owner.
- Gmail read budgets and cancellation through the actual SDK fetch adapter.
- Gmail-native Send; web sends remain claimed and reconciled using the existing
  lifecycle. An uncertain send is checked in Gmail Sent and is never
  automatically resent.
- Existing reply creation, attachment ownership/generation checks, retained
  draft archival, settings validation, activity ownership and same-origin write
  protection.

## Validation evidence

- `pnpm check` — passed, including documentation, structure, lint, formatting,
  typecheck, extension checks, 411 UI tests and quality-gate tests.
- `pnpm --filter @workspace/api-server run build:artifact` — passed.
- `pnpm check:http` — passed, 556 HTTP contract tests with real API
  authentication against a disposable schema.
- Targeted isolated service suites — 219 tests passed across router boundaries,
  Gmail OAuth, mailbox identity, message lifecycle, tracking, conversations,
  replies, label import, rich composer, recipient behavior, owner isolation,
  connector failures and the installed connector SDK transport contract.
- `pnpm check:structure` — 745 modules scanned, 211 API source files reachable,
  zero production value-import cycles.
- `pnpm check:docs` — passed.

## Evidence limits

Provider edges were mocked in service tests. These checks do not prove that a
live Gmail account or Replit-managed connector is currently authorized, do not
send email, and do not verify a published signed-in browser journey.
