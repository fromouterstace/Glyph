# Complexity closure audit — November 29, 2026

This is a dated verification record, not a guarantee that the application has
no defects. Maintained rules live in [the testing canon](testing-canon.md).

## Reassessment — December 17, 2026

The historical baseline below remains the pre-refactor count: 94 functions above
12, including 74 in product code. A fresh full-workspace run after that closure
measured **808 maintained files and 9,186 functions**, with a maximum of 12 and
**zero functions above 12**. The areas measured were:

| Area                 | Files | Functions |
| -------------------- | ----: | --------: |
| API                  |   223 |     1,763 |
| Glyph                |   286 |     3,292 |
| Gmail extension      |    12 |       179 |
| Shared libraries     |    32 |        81 |
| Mockup sandbox       |    63 |       334 |
| Tooling and tests    |   191 |     3,537 |
| ESLint configuration |     1 |         0 |

No functions remain as exceptions. No further complexity refactor was needed
for this reassessment because the measured result is already at the target.
No complexity-specific ESLint suppressions were found.
The scope is the same ESLint selection and modified variant described below:
maintained `.js`, `.mjs`, `.ts` and `.tsx` files. Configured exclusions are
`node_modules`, `dist`, `build`, `generated`, `.local`, `.agents`,
`.conversation` and `attached_assets`. ESLint does not measure other file
formats or third-party implementation code.

`pnpm check:complexity` is now an explicit stage in the normal `pnpm check` and
`pnpm check:all` paths, in addition to `pnpm lint` enforcing the same ceiling.
The standard regression inventory requires that stage, the quality-chain
negative control proves its failure stops the chain before lint, and existing
fixtures prove that score 12 passes while score 13 fails across API, Glyph,
shared library, extension, sandbox and tooling sources. Neither threshold nor
test-body budgets were relaxed.

The storage construction remains an explicit `IdentityPoolClient` passed through
Cloud Storage's documented `authClient` option. Google documents the
[`IdentityPoolClient`](https://docs.cloud.google.com/nodejs/docs/reference/google-auth-library/latest/google-auth-library/identitypoolclient)
and its external-account credential source, and the
[Storage constructor](https://googleapis.dev/nodejs/storage/latest/Storage.html)
accepts an `AuthClient`. The development sidecar's audience, token and
credential endpoints, token field, Google universe and storage scope are covered
by the credential-shape test. A read-only development lookup authenticated
through the sidecar and returned the expected not-found result; no object was
created, changed or deleted.

Fresh API startup emitted no Google authentication deprecation warning. The
separate Clerk development-instance telemetry notice remains visible and is
outside this task's scope; it was not suppressed. The browser also reports
Clerk development keys. The development API logged a Salesforce sync
`access_denied` retry; this is unrelated to Google storage authentication.
Final validation results follow.

## Final verification — December 17, 2026

- `pnpm check:all` passed, including the required complexity stage, quality
  tests, database/service integration, and the full HTTP/smoke/runtime harness:
  68 UI test files, 63 database contracts plus one alert-queue test, 699 service
  tests across 49 files, 13 process-lifecycle tests and 576 runtime tests passed.
- `pnpm check:http` also passed independently: all 576 isolated HTTP contract
  tests passed against the real API and a disposable schema.
- `NODE_ENV=production PORT=3000 BASE_PATH=/ pnpm -r --if-present run build:artifact`
  passed for the API and Glyph artifacts. The extension archive matched all 16
  reviewed source files, and the production web HTTP gate passed.
- The final complexity scan reported 808 maintained files, 9,186 functions,
  maximum 12 and zero above 12. `pnpm check:docs` passed for 79 documents, 311
  local links and 85 maintained commands. Formatting and `git diff --check`
  passed.
- After restarting the API and Glyph workflows, the API listened normally and
  the development storage lookup authenticated through the sidecar and returned
  the expected not-found result. No object was created, changed or deleted.
- No production data, production schema or live email was changed by this work.
- A later completion-validation batch ran heavy suites concurrently and reported
  timeouts in a Salesforce browser test and a 5-second Glyph UI test, plus a
  generic HTTP setup failure. The serial `pnpm check:all`, `pnpm check:http` and
  composer/Glyph runs passed; no unrelated test timeout or behavior was changed.
- Warnings outside scope: the API bundle reported 8.9 MB; Clerk printed its
  development telemetry and development-key notices; the development API
  logged a Salesforce sync retry with `access_denied`.

## Scope and result

- Baseline: 567 linted files, 94 functions above modified cyclomatic complexity
  12; 74 were in API/Glyph/extension/shared product code.
- Closure scan: 570 linted files, 6,808 measured functions, maximum score 12,
  zero functions above 12. The three added executable modules are the inventory
  command, storage-auth regression test and shared activity-icon component.
- Remaining measured exceptions: **none**.
- No lint exemptions, warning filters, generated-source edits or source-scope
  reductions were used. ESLint's enforced ceiling changed from 20 to 12.
- `pnpm check:complexity` reproduces the inventory; append `-- --json` for
  machine-readable output. `pnpm lint` is the mandatory enforcement gate
  already chained into quality and production preflight.
- Boundary fixtures verify score 12 is accepted and 13 rejected in API, Glyph,
  shared library, extension, sandbox and tooling scopes. Test-body budgets
  remain 50/100/150/200 lines; their negative controls passed.

The metric is ESLint's **modified** variant, not classic cyclomatic or cognitive
complexity. It measures functions in maintained `.js`, `.mjs`, `.ts` and `.tsx`
files selected by the existing ESLint configuration. Vendor, generated, build,
local agent state and uploaded-asset exclusions are unchanged. Other file
formats and external provider implementations are not measured.

## Refactor boundaries

- API: separate provider identity/permission checks, page validation, checkpoints,
  error classification, MIME serialization and delivery preparation. Keep claims,
  reply checks, persistence and submission ordering explicit.
- UI: separate directory/editor state from rendering, focused action/review
  components and signal presentation. Preserve keyed sessions, polling edits,
  owner-only controls, fallback snapshots and stale-response generation guards.
- Extension: separate tracking preparation/attachment from recovery, trusted
  Calendar navigation, notification delivery and toolbar-parent validation.
  Preserve Gmail's native Send, connection epochs and draft recovery.
- Tooling/tests: separate CSV quoting, database-review policy, manifest entries,
  smoke phases and provider fixture handlers. Do not relax assertions or
  destructive-SQL protections.

The service tests caught a stale checkpoint in an initial worker extraction.
The failure handler was corrected to retain the latest claimed state before
the batch was accepted. Frontend tests caught an assumption that a deferred
fetch resolver was installed synchronously; the test now awaits request
preparation while retaining immediate loading/old-contact exclusion assertions.

## Google authentication warning

The startup warning came from the storage dependency's generic `credentials`
constructor in `google-auth-library`, not from the Gmail OAuth flow.
Storage now receives an explicit `IdentityPoolClient` through its supported
`authClient` option. Replit's audience, token endpoint, credential endpoint,
JSON token-field format, Google universe and storage scope are preserved.
No credentials were replaced or printed.

Construction regression checks passed without the deprecation warning.
A live development read-only object lookup authenticated and returned the
expected not-found result. No object was created, overwritten or deleted.
The restarted API listens normally without the targeted Google warning; Glyph
and the component preview server also restarted successfully.

Reference: [Google's external credential guidance](https://cloud.google.com/docs/authentication/external/externally-sourced-credentials).

## Complete baseline inventory

Each `line: score` identifies a function in the pre-refactor snapshot, not a
current line number. Every entry was removed from the above-12 inventory;
the closure scan also checks newly extracted functions.

| Source                                                          | Baseline line: score    |
| --------------------------------------------------------------- | ----------------------- |
| `artifacts/api-server/src/app.ts`                               | 80: 15                  |
| `artifacts/api-server/src/lib/calendar-provider-error.ts`       | 32: 13                  |
| `artifacts/api-server/src/lib/gmail-display-html.ts`            | 8: 13                   |
| `artifacts/api-server/src/lib/gmail-label-import.ts`            | 132: 19                 |
| `artifacts/api-server/src/lib/gmail-label-parser.ts`            | 95: 14                  |
| `artifacts/api-server/src/lib/gmail-native.ts`                  | 135: 13                 |
| `artifacts/api-server/src/lib/gmail-oauth-transport.ts`         | 243: 15                 |
| `artifacts/api-server/src/lib/gmail-oauth.ts`                   | 280: 14                 |
| `artifacts/api-server/src/lib/gmail-rate-limit.ts`              | 51: 15                  |
| `artifacts/api-server/src/lib/gmail-replies.ts`                 | 123: 19                 |
| `artifacts/api-server/src/lib/mime-message.ts`                  | 26: 19                  |
| `artifacts/api-server/src/lib/salesforce-crm-provider.ts`       | 81: 16, 148: 15         |
| `artifacts/api-server/src/lib/salesforce-crm-worker.ts`         | 19: 20                  |
| `artifacts/api-server/src/lib/salesforce-fields.ts`             | 83: 14                  |
| `artifacts/api-server/src/lib/salesforce-lead-conversion.ts`    | 148: 17                 |
| `artifacts/api-server/src/lib/salesforce-worker.ts`             | 51: 14                  |
| `artifacts/api-server/src/lib/sequence-dispatch.ts`             | 183: 15                 |
| `artifacts/api-server/src/lib/sequence-enrollment.ts`           | 92: 15                  |
| `artifacts/api-server/src/lib/slack-alert-worker.ts`            | 18: 18                  |
| `artifacts/api-server/src/routes/glyph-native.ts`               | 39: 17                  |
| `artifacts/api-server/src/routes/glyph-tracking.ts`             | 116: 15, 187: 15        |
| `artifacts/api-server/src/routes/glyph.ts`                      | 421: 15                 |
| `artifacts/glyph/src/components/calendar-availability.tsx`      | 130: 20, 411: 14        |
| `artifacts/glyph/src/components/compose-dialog.tsx`             | 118: 20                 |
| `artifacts/glyph/src/components/contact-enroll-bar.tsx`         | 15: 19                  |
| `artifacts/glyph/src/components/crm-editor.tsx`                 | 25: 18                  |
| `artifacts/glyph/src/components/crm-workspace.tsx`              | 152: 17                 |
| `artifacts/glyph/src/components/dashboard-sections.tsx`         | 195: 14                 |
| `artifacts/glyph/src/components/email-attachments.tsx`          | 107: 14                 |
| `artifacts/glyph/src/components/email-list-panel.tsx`           | 217: 16                 |
| `artifacts/glyph/src/components/engagement.tsx`                 | 64: 14                  |
| `artifacts/glyph/src/components/gmail-authorization.tsx`        | 24: 14, 155: 15         |
| `artifacts/glyph/src/components/label-import.tsx`               | 190: 15                 |
| `artifacts/glyph/src/components/lead-csv-import.tsx`            | 23: 19                  |
| `artifacts/glyph/src/components/message-summary.tsx`            | 10: 15                  |
| `artifacts/glyph/src/components/message-workflow-actions.tsx`   | 6: 14                   |
| `artifacts/glyph/src/components/salesforce-crm-record.tsx`      | 103: 13                 |
| `artifacts/glyph/src/components/salesforce-crm.tsx`             | 95: 19                  |
| `artifacts/glyph/src/components/salesforce-field-insert.tsx`    | 285: 18, 314: 14        |
| `artifacts/glyph/src/components/salesforce-sequence-picker.tsx` | 51: 20, 260: 13         |
| `artifacts/glyph/src/components/salesforce-settings.tsx`        | 54: 19                  |
| `artifacts/glyph/src/components/salesforce-sync-status.tsx`     | 27: 16                  |
| `artifacts/glyph/src/components/shell.tsx`                      | 72: 16, 134: 15         |
| `artifacts/glyph/src/components/slack-settings.tsx`             | 16: 15, 66: 16          |
| `artifacts/glyph/src/lib/glyph.ts`                              | 52: 15                  |
| `artifacts/glyph/src/lib/sequences.ts`                          | 76: 17                  |
| `artifacts/glyph/src/lib/tracking-origin.ts`                    | 14: 14                  |
| `artifacts/glyph/src/pages/activity.tsx`                        | 46: 15, 184: 17         |
| `artifacts/glyph/src/pages/companies.tsx`                       | 37: 19                  |
| `artifacts/glyph/src/pages/company-detail.tsx`                  | 46: 20                  |
| `artifacts/glyph/src/pages/contacts.tsx`                        | 40: 19                  |
| `artifacts/glyph/src/pages/dashboard.tsx`                       | 69: 14                  |
| `artifacts/glyph/src/pages/library.tsx`                         | 21: 17                  |
| `artifacts/glyph/src/pages/public-calendar-booking.tsx`         | 26: 17, 229: 13         |
| `artifacts/glyph/src/pages/sequence-detail.tsx`                 | 58: 20                  |
| `artifacts/glyph/src/pages/settings.tsx`                        | 21: 13                  |
| `artifacts/mockup-sandbox/src/components/ui/chart.tsx`          | 133: 16, 187: 20        |
| `extensions/build.mjs`                                          | 27: 13                  |
| `extensions/glyph-gmail/background.js`                          | 227: 17, 295: 19        |
| `extensions/glyph-gmail/calendar.js`                            | 278: 13, 325: 13        |
| `extensions/glyph-gmail/gmail.js`                               | 441: 19, 563: 15        |
| `lib/api-client-react/src/custom-fetch.ts`                      | 335: 16                 |
| `scripts/lib/branch-protection.mjs`                             | 25: 17                  |
| `scripts/lib/database-safety.mjs`                               | 28: 13, 83: 14, 149: 13 |
| `scripts/lib/extension-archive.mjs`                             | 70: 13                  |
| `scripts/lib/health-probe.mjs`                                  | 21: 15                  |
| `scripts/lib/release-regression.mjs`                            | 23: 15                  |
| `scripts/lib/smoke-checks.mjs`                                  | 130: 20                 |
| `scripts/lib/source-structure.mjs`                              | 13: 13                  |
| `scripts/test-gmail-extension.mjs`                              | 324: 14                 |
| `scripts/tests/gmail-oauth.integration.test.mjs`                | 38: 17                  |
| `scripts/tests/salesforce-crm.integration.test.mjs`             | 35: 14                  |
| `scripts/tests/salesforce-fields.integration.test.mjs`          | 68: 19                  |
| `scripts/tests/salesforce-lead-conversion.integration.test.mjs` | 33: 16                  |
| `scripts/tests/salesforce-leads.integration.test.mjs`           | 25: 15                  |
| `scripts/tests/salesforce-reports.integration.test.mjs`         | 38: 19                  |
| `scripts/tests/salesforce.integration.test.mjs`                 | 20: 16                  |
| `scripts/tests/sequences.integration.test.mjs`                  | 44: 15                  |

## Verification

- Full-workspace complexity inventory: passed.
- Strict workspace TypeScript: passed.
- Storage construction and live read-only lookup: passed.
- `pnpm check:all` followed by
  `NODE_ENV=production PORT=3000 BASE_PATH=/ pnpm -r --if-present run build:artifact`:
  **passed with exit code 0**.
- Full quality chain: strict lint with zero permitted warnings, independent
  formatting verification, workspace TypeScript, database-plan/documentation/
  source-discovery guards, composer discovery and extension package parity passed.
- Unit/coverage runner: 637 tests passed; all required critical sources were
  present and their existing coverage requirements passed.
- Extension/discovery runner: 134 tests passed. The focused Gmail extension
  DOM/background batch also passed all 98 tests.
- Frontend: all 287 tests in 49 suites passed, including the deferred navigation
  request check. Quality-gate negative controls: all 22 tests passed.
- Isolated database contracts: 61 tests passed; alert queue: 1 passed; provider/
  service integration: 453 tests in 33 suites passed; real-process readiness,
  schema and shutdown contracts: 11 passed.
- Fresh compiled runtime: real API-auth boundaries, 433 HTTP contracts and smoke
  probes passed. API and web production artifacts built successfully; route
  chunk, asset graph, extension archive and production response-header gates passed.
- The previously failed development `http-contracts` workflow was restarted
  after the code batch and now passes all 433 contracts against the running app.
- Final documentation, baseline-inventory accounting and whitespace/diff checks
  passed. Counts above describe runner invocations, not a deduplicated test total.

No production data changes, schema changes, real emails, live Salesforce writes,
Slack posts, Calendar invitations or publishing were performed.

## Notices outside this task

Fresh development startup still prints Clerk's development-instance telemetry
notice, and the preview browser warns that development keys are loaded. The
capture environment also reports software-WebGL fallback / unavailable GPU
adapters. The API bundler marks its large development bundle size. These are
not the Google credentials-constructor warning, were not suppressed, and are
not evidence about the configuration of the published application.

The screenshot confirms the public sign-in landing page renders, not signed-in
workflows. Frontend state/interaction regressions are checked by the automated
component suites; runtime probes exercise real API authentication boundaries
and the fresh compiled web artifact. No signed-in browser or live send was used.
