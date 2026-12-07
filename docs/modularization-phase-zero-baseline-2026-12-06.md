# Modularization Phase 0 baseline

**Date:** 2026-12-06, America/Los_Angeles  
**Source revision:** `20e1ef0` (working tree; changes are uncommitted)  
**Scope:** Glyph/API production-source graph, current gate inventory, and
behavior-preservation prerequisites for the modularization roadmap. This is
static/local evidence only, not live OAuth, provider or production evidence.

## Current source and graph evidence

- `pnpm check:structure`: passed with **729 modules scanned**, **172 Glyph**
  and **196 API** files reachable from app/test/config roots, and **0 production
  value-import cycles** in the covered app source graph.
- Scope uses the existing TypeScript compiler resolver for frontend aliases and
  relative imports. The graph covers `artifacts/glyph/src` and
  `artifacts/api-server/src`, including resolved local re-exports and literal
  `import()`/`require()` edges. Generated files and package/dependency edges are
  outside this value-cycle assertion. Existing all-repository scanning,
  reachability roots, literal-load recognition and fail-closed dynamic-load
  checks remain separate and intact.
- Type-only import/export declarations, all-type named specifiers and type-only
  `import = require()` declarations remain reachability edges but are excluded
  from the runtime value-cycle graph. Mixed type/value imports remain runtime
  edges. Application `import.meta.glob` and computed loading remain unsupported
  in production and fail closed.
- The cycle finder reports concrete source paths for each detected back edge.
  A cycle in a test fixture is a required failing negative control, not a
  repository finding.
- The classic Gmail extension remains outside the TypeScript value-import
  graph. It is injected as multiple manifest-ordered scripts whose shared
  behavior uses browser globals; treating it as an ordinary static module graph
  would produce misleading results. The mockup sandbox and Node tooling are
  not included in the app cycle assertion.
- Generated client files, built output and third-party modules remain excluded.
  The audit report describes the broader inventory and its remaining limits.

## Phase-0 regression controls

The existing source-structure contract file is still a required
`test:contracts` runner entry and still exercises the actual CLI in a disposable
workspace. The focused source tests cover:

- Correct app entrypoint inventory.
- Static imports, side effects, re-exports, literal lazy imports and
  `require()`.
- Erased import/export declarations, mixed type/value declarations and
  TypeScript import-equals.
- Positive acceptance of separate type-only cycles.
- Concrete cycle diagnostics and CLI rejection for both production apps.
- Compiler path-alias resolution, dynamic imports and re-export reachability.
- Existing orphan-source, computed-loading and `import.meta.glob` denial cases.

Focused results: `pnpm --filter @workspace/scripts exec tsx --test
test-source-structure.mjs source-structure.contract.test.mjs` — **18 passed,
0 failed**. The first test run caught a newline-sensitive diagnostic assertion;
the assertion was fixed to inspect the wrapped path, and the complete focused
suite passed on rerun.

## Behavior-preservation matrix

These are existing required suites to retain when the associated phase runs.
Their discovery/presence does not prove live provider behavior, browser
acceptance or that any suite was executed during Phase 0.

| Roadmap phase / boundary | Existing regression coverage to retain | Known prerequisite or limit |
| --- | --- | --- |
| Phase 1 — integrity semantics | `scripts/database-integrity.integration.test.mjs`; `scripts/database.integration.test.mjs`; `scripts/tests/salesforce-quota.integration.test.mjs`; `scripts/tests/salesforce-connector-sdk.integration.test.mjs`; `scripts/tests/salesforce-crm.integration.test.mjs` | Independently verify every catalog semantic and transport/quota failure path. Do not create the oracle from the same schema under review. |
| Phase 2 — mailbox routes and ownership | `scripts/tests/router-boundaries.integration.test.mjs`; `scripts/tests/owner-isolation.integration.test.mjs`; `scripts/tests/message-lifecycle.integration.test.mjs`; `scripts/tests/web-replies.integration.test.mjs`; `scripts/tests/rich-composer.integration.test.mjs`; `scripts/tests/gmail-oauth.integration.test.mjs` | Keep each child route's own authorization, verified mailbox, same-origin checks and uncertain-send reconciliation. |
| Phase 3 — worker lifecycle and side effects | `scripts/server-process.integration.test.mjs`; `scripts/tests/calendar-salesforce-conversions.integration.test.mjs`; `scripts/tests/individual-sequences.integration.test.mjs`; `scripts/tests/sequences.integration.test.mjs` | **Gap:** the process harness starts `src/app.ts`; the production `src/index.ts` worker composition and all ten start/stop handles need direct orchestration coverage before extraction. Preserve each claim/checkpoint and in-flight shutdown behavior. |
| Phase 4 — Gmail extension | `scripts/test-gmail-extension.mjs`; `scripts/test-gmail-background.mjs`; `scripts/tests/rich-composer.integration.test.mjs`; `pnpm check:extension` package parity | JSDOM/contract tests do not verify all live Chrome/Gmail DOM releases or actual browser extension acceptance. |
| Phase 5 — UI controllers | `artifacts/glyph/tests/sequence-creation-wizard.test.tsx`; `artifacts/glyph/tests/salesforce-sequence-picker.test.tsx`; `artifacts/glyph/tests/salesforce-report-enrollment.test.tsx`; `artifacts/glyph/tests/individual-review.test.tsx`; `artifacts/glyph/tests/rich-editor.test.tsx`; `artifacts/glyph/tests/calendar-availability.test.tsx`; `artifacts/glyph/tests/attachments.test.tsx`; `artifacts/glyph/tests/session-recovery.test.tsx`; `artifacts/glyph/tests/error-state.test.tsx` | Keep shared-lead and individual-draft flows distinct. JSDOM UI tests do not prove a complete signed-in user journey. |
| Phase 6 — inventory and validation | `scripts/source-structure.contract.test.mjs`; `scripts/regression-inventory.contract.test.mjs`; `scripts/quality-gates.integration.test.mjs`; `scripts/lib/composer-test-inventory.mjs`; `pnpm check:all` | Existing aggregate and dedicated gates may overlap, but no check should be removed without measured evidence and negative controls. |

## Gate run

| Command | Result |
| --- | --- |
| `pnpm check:structure` | Passed after implementation: 729 scanned, 172 Glyph + 196 API reachable, 0 value cycles. |
| `pnpm check:complexity` | 728 files, 8,871 functions, max 12, zero above 12; the project's full lint stage passed after removing an unused import caught by the gate. |
| Focused source unit and actual-CLI contract tests | 18 passed. |
| `pnpm check` | Passed on a full background run: database, docs, structure, lint, formatting, workspace typecheck, composer/extension gates, unit tests (786), contract tests (147), frontend tests (409 across 64 files), and quality-gate tests (30). Every reported test passed. |
| First foreground `pnpm check` attempt | The shell's 300-second command limit interrupted it after the frontend suite started; the isolated frontend rerun passed (409 tests), then the full aggregate chain was rerun successfully. This is a runner timeout, not a test failure. |
| Final Phase 0 complexity check | 728 files and 8,871 functions; maximum 12, zero above the limit. The cycle-checker implementation itself satisfies the existing threshold. |
| Documentation and whitespace checks | Passed after this baseline was added; final counts recorded by the documentation checker. |

No schema, database, API provider, OAuth, permission, sending or customer-data
operation was performed. Do not interpret the local gate result as proof of a
successful production login, browser workflow, Salesforce call or deployed
recovery.
