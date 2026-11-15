# Build, redundancy and unused-code audit — November 15, 2026

## Scope

Reviewed root/package build orchestration, workspace dependency ownership,
TypeScript configuration, API bundling, frontend lazy chunks and release checks.
Ran the compiler-resolved workspace import graph and a supplementary scan for
identical nontrivial function bodies and single-reference named function exports
in application code. Dependency candidates were checked against source imports,
CSS plugins, package peers, generator requirements and build/runtime resolution.

This extends the [earlier simplification audit](simplification-audit-2026-11-12.md)
and [bundle audit](build-bundle-audit-2026-11-14.md); their measurements are
historical, not fresh performance measurements.

## Cleanup

Removed six direct dependency declarations:

| Location        | Removed declaration                   | Reason                                                                                                                                                         |
| --------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root            | `@replit/connectors-sdk`              | No root runtime consumer; the API owns and retains its actual runtime dependency, and integration aliases resolve through that package                         |
| Glyph           | `@clerk/themes`                       | No theme import; the app uses its maintained custom Clerk appearance                                                                                           |
| API             | `cookie-parser`, `cors`               | Neither package is imported or registered; removing unused packages does not remove working cookie handling, same-origin enforcement or any active CORS policy |
| API development | `@types/cookie-parser`, `@types/cors` | Type packages for the unused middleware                                                                                                                        |

Removed the unreferenced internal `companySummary` wrapper. The actual
owner-bound company detail query and its private summary implementation remain.
No route, public generated API export, database definition, stored file, user
record or compatibility adapter was removed.

The package manager regenerated the lockfile and a frozen-lockfile workspace
installation succeeded. Fewer direct declarations do not by themselves establish
smaller browser bundles: unused packages may already be absent from those bundles
or remain valid transitive dependencies.

## Stronger prevention

Previously `pnpm check:structure` targeted only Glyph frontend files. It now
shares one compiler-resolved graph across both shipped apps, with explicit
frontend and API entrypoints. Both reject unsupported computed imports rather
than silently undercounting edges.

The resulting scan covers 423 owned source/config/test modules and retains
81 frontend and 79 API source files. New inventory and real-command fixtures
verify both entrypoints, a successful reachable graph, and failing orphan-file
and computed-import cases for each app. Contract fixtures run from temporary
repositories; they do not add test-only files to application source trees.

The mandatory quality chain still fails when source discovery fails. No lint,
complexity, test-size, selected-source coverage, schema, authentication or build
threshold was relaxed.

## Intentionally retained

- CSS-only `tw-animate-css` and Tailwind typography loading.
- Required Testing Library DOM, Tiptap ProseMirror, logging-worker and type peers.
- Sandbox component inventory, generated OpenAPI clients/types, Chrome manifest
  scripts and explicit CLI entrypoints.
- Gmail compatibility transports, bounded retries, uncertain-send handling,
  owner checks and retained-state lifecycle code.
- Deferred editor/PDF loading and current bundle/header/source-map checks.
- Separate fast, database/service and fresh-runtime checks; artifact builds do
  not recursively repeat the full root preflight.

Fresh-runtime verification deliberately rebuilds output rather than trusting an
older artifact directory. This cleanup does not remove that validation build or
claim every release/CI command performs only one artifact compilation.

The supplementary exact-body scan found no further identical application
function bodies above its 170-character threshold. It excludes generated output
and test/tooling bodies and is not a semantic-duplication detector.

An additional entrypoint-only graph pass identified the database-access inspector
outside the two server/browser entry graphs. It is intentionally retained:
`pnpm check:database-access` imports it for the independent restricted-role safety
check. Treating every non-browser/non-server module as dead would remove a real
operational guardrail.

## Evidence limits

The import graph deliberately treats test/config consumers as roots and retains
type-only edges. It does not prove every exported symbol or branch is used in
production. No unreferenced file was automatically deleted.

This audit does not establish zero remaining semantic duplication, quantify
runtime speed improvements, verify live provider access or prove a regression
probability.

Package installation still reports the sandbox's deprecated Recharts release
and the transitive `node-domexception` package. API startup also reports a Google
authentication constructor deprecation. These are retained upgrade candidates,
not unused-code evidence; this cleanup does not claim all third-party warnings
are eliminated or change working storage credentials to suppress a warning.

## Verification recorded for this change

`pnpm check:all` passed:

- Documentation, source reachability, lint, formatting, TypeScript, discovery
  and selected critical-source coverage.
- 467 fast unit checks, 115 contracts, 172 frontend checks and 19 gate controls.
- 56 isolated database/integrity/repair checks, one alert-queue check,
  223 service integration checks and 11 server-process checks.
- Fresh artifact compilation, route/asset/header checks and 277 runtime HTTP
  checks, including real unauthenticated/forged-auth denials and smoke cases.
- Current route budgets: initial graph 488/600 KiB, Emails entry 36/120 KiB,
  Emails first-load graph 554/700 KiB, composer 428/520 KiB. These are current
  limits/observations, not measured savings caused by this cleanup.

Both managed app workflows restarted successfully. Development health and
readiness returned 200; the unauthenticated sign-in page rendered correctly.
The screenshot does not attest to successful Google account login.

Tests used isolated fixtures. No production schema/data, stored uploads, real
mail, external bookings or live tracking records were modified by this audit.
