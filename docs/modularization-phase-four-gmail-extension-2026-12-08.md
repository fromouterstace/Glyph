# Phase 4 — Gmail extension boundaries

**Completed:** 2026-12-08  
**Scope:** R04  
**Prerequisites:** Phase 0 and stable backend interfaces from Phase 2

## Changes

- Extracted recipient normalization, recipient limits, and identity/copy
  snapshot serialization into a dependency-free policy script.
- Moved Gmail recipient, sender and subject discovery, compose/editor detection,
  link discovery, and toolbar placement into a Gmail DOM adapter.
- Moved tracking snapshot/recovery, original-copy reconstruction, tracked-link
  application/restoration, and preparation payload creation into a tracking
  module.
- Moved capture listeners, mutation observation, synchronous pre-Send checks,
  and disposal into a lifecycle module. Gmail's Send button, native shortcuts,
  and sending behavior remain untouched.
- Kept the classic-script extension architecture and same-origin messaging
  bridge. Both the manifest content scripts and the background reinjection path
  load the extracted scripts in dependency order. No permissions, public bridge
  messages, or backend interfaces changed. The extension patch version was
  incremented because the installed package now includes the additional
  content-script files; the database schema is unchanged.

## Preserved behavior

- Multiple compose windows keep independent state; helper editors such as
  Gemini prompts are excluded.
- To/Cc/Bcc roles, duplicate rejection, recipient-change invalidation, stale
  preparation rejection, link restoration, and compose disposal retain their
  regression coverage.
- Native Gmail Send and shortcuts are never intercepted or triggered by Glyph.
- Invalidated extension contexts restore only tracked changes that remain
  untouched, show draft-safe recovery, and do not send or automatically retry.
- Existing background update/reconnect recovery continues to reinject only into
  top-level Gmail tabs, now with all required scripts in order.

## Validation evidence

- `pnpm --filter @workspace/scripts run test:gmail-extension` — **99 passed**,
  including DOM/content-script and background contracts.
- `pnpm check:extension` — passed; generated ZIP matched all **16** reviewed
  source files.
- `pnpm --filter @workspace/scripts exec tsx --test test-gmail-extension.mjs`
  — **67 passed** for compose DOM, tracking, multiple-window, helper-editor,
  recipient-change, native-Send, invalidated-context and disposal regressions.
- Formatting and lint checks passed for changed extension and test sources.

## Evidence limits

These checks use simulated DOMs and controlled extension runtimes. They do not
establish acceptance against a live Chrome/Gmail release. Any real browser
observation remains separately authorized. No live Gmail request, email send,
provider credential, or customer message content was used.
