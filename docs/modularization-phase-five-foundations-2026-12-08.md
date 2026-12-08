# Phase 5 — Shared frontend foundations

**Date:** 2026-12-08  
**Scope:** Shared utility ownership and app composition only

## Changes

- Split path handling, date/percentage/initial formatting, error presentation,
  session/polling hooks, and broad query invalidation into focused frontend
  modules. Kept `lib/glyph.ts` as a compatibility export surface for existing
  consumers.
- Reduced `App.tsx` to the router and app composition. Moved lazy page routes
  and protected-route wrappers to `app-routes.tsx`, provider configuration to
  `app-providers.tsx`, and Clerk account/session cache behavior to
  `app-session-bridge.tsx`.
- Kept route paths, lazy page imports, sign-in walls, base-path handling,
  Clerk appearance/localization, MCP authorization navigation, session reset,
  and account-switch cache clearing unchanged.
- Added focused coverage for base-path stripping and verified that changing
  accounts clears cached data, changing sessions resets session health, and
  the Clerk listener is disposed.
- Updated route and lazy-page inventory contracts to inspect the extracted
  route registry, and pinned the new UI suites in the reviewed test inventory.

## Validation

- `pnpm check` passed: database, docs, source structure, lint, formatting,
  typecheck, composer and extension gates, unit tests, contract tests, and
  quality-gate tests.
- Focused frontend tests passed: 11 tests across session, sign-in form, and
  path behavior.
- Route contract tests passed: 9 tests, including missing-route and missing
  lazy-chunk negative controls.
- Production artifact build passed, including route chunk, asset graph, and
  production web-serving gates. The protected routes remain lazy; the initial
  JavaScript graph was 518/600 KiB, the Emails first-load graph was
  585/700 KiB, and the composer remains deferred.
- The public `/` route rendered in the app preview. The screenshot browser was
  signed out, so authenticated pages were not visually verified.

## Limits

- This delivery does not extract composer, audience/enrollment, individual
  review, rich-editor, or calendar controllers; those remain separate Phase 5
  deliveries.
- Automated route/chunk and UI tests do not prove real Clerk sign-in or a full
  signed-in browser journey.
