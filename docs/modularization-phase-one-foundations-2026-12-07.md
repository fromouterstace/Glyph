# Modularization Phase 1 — low-level foundations

**Date:** 2026-12-07, America/Los_Angeles  
**Scope:** Database-integrity contract ownership and Salesforce transaction and
identity boundaries. Local code and isolated-test evidence only; no production,
live provider or database schema operation.

## Changes

- Added `database-integrity-types.ts` as a dependency-free leaf for check,
  primary-key, index and reference contract types. Every integrity domain module
  now imports types from that leaf rather than from the aggregator.
- Kept `database-integrity-contract.ts` as the explicit aggregation point and
  re-exported the types there for existing consumers. The contract builders,
  contract arrays, SQL expressions, fingerprints and accepted catalog
  equivalences were not changed.
- Added `salesforce-types.ts` for the shared connection identity. The provider
  continues to re-export `SalesforceIdentity` as a compatibility surface.
- Moved the CRM sync transaction wrapper into
  `salesforce-crm-transaction.ts`. It retains the same advisory lock, then sets
  the same transaction-local capability before calling its callback. It does
  not accept an HTTP-supplied capability; provider requests remain outside the
  short transaction.
- The CRM store continues re-exporting `withCrmSyncTransaction` for existing
  consumers. Quota persistence now imports the low-level transaction boundary
  directly instead of depending on the CRM scan store.

No schema, migration, readiness requirement, API, Salesforce quota rule,
polling interval, provider retry, or user-facing behavior changed. No write
retry was added.

## Validation

| Check                                                                                                             | Result                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `pnpm run typecheck`                                                                                              | Passed across libraries, API, web, sandbox and scripts.                                                                 |
| `pnpm check:structure`                                                                                            | Passed: 732 modules scanned, 172 Glyph and 199 API files reachable, 0 production value-import cycles.                   |
| `pnpm check:database`                                                                                             | Passed: 33 versioned reviews and SQL plans verified; no database connection made.                                       |
| Focused Prettier and ESLint checks on changed source                                                              | Passed.                                                                                                                 |
| `pnpm check`                                                                                                      | Passed: all required stages, including 786 unit, 147 contract, 409 UI and 30 quality-gate tests.                        |
| `GLYPH_DATABASE_TESTS=1 pnpm --filter @workspace/scripts exec tsx --test database-integrity.integration.test.mjs` | Passed: 21 tests, including exact check/index/key/reference manifest coverage and isolated semantic rejection controls. |
| Salesforce quota, connector SDK, CRM mirror, field, Lead, and connection-check integration suites                 | Passed: 123 tests across 6 files.                                                                                       |
| Salesforce activity and Lead-status integration suites                                                            | Passed: 31 tests across 2 files.                                                                                        |

The tests use isolated schemas and provider fixtures; they do not establish
production catalog state, managed connector configuration, actual Salesforce
permissions or live provider behavior.

## Preserved boundaries and remaining limits

- Existing imports through the database contract aggregator and Salesforce
  provider/store remain supported.
- Durable quota holds, recovery-probe fencing, lock/capability ordering,
  principal identity checks, and CRM checkpoint behavior remain covered by the
  existing integration suites.
- Salesforce activity export is covered with isolated database claims and
  mocked provider calls, not a live Salesforce Task creation.
- No Gmail MIME type extraction was needed for this phase.
- Phase 2 mailbox route and transport extraction has not started.
