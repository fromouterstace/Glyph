# Application regression coverage audit — November 12, 2026

## Scope and interpretation

Reviewed the release command chain, checked-in CI, test discovery, test-size
enforcement, declared account-data routes, Companies navigation and directory
behavior, database fixtures, tracking/alert boundaries and dependency advisories.
The existing authentication, Gmail, conversation/reply, attachment, contact,
retained-state and shutdown suites remain required.

This is a risk-weighted audit and executable regression coverage, not proof that
all defects are absent, that every source branch is covered, or that regressions
have a measurable probability below one percent.

## Gaps closed

| Gap                                                                                                        | Change and evidence boundary                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CI stopped after fast checks/builds and PostgreSQL integration                                             | CI now requires `pnpm check:runtime`: a fresh production web build, actual API middleware in an isolated process/schema, HTTP contracts and compiled-asset smoke. This also joins `check:all`, with a failure-propagation negative control.                                                                                                             |
| Manual HTTP endpoint list could miss new private routes                                                    | HTTP checks discover literal Express route declarations. The current inventory contains 53 method/path cases including HEAD parity. Each rejects anonymous, invalid-bearer, forged-owner and combined-forgery requests. Public pixel/link exceptions are exact. Unsupported computed/chained declarations fail discovery rather than reducing coverage. |
| Companies directory had no dedicated UI suite                                                              | Six scenarios cover detail links/contact counts, unknown last communication, loading/retry, empty results, debounced search/page reset, clearing search and pagination/refresh boundaries.                                                                                                                                                              |
| Companies protection/navigation could disappear independently of lazy chunks                               | Source contracts require protected list/detail wrappers, their route registrations and left navigation. Negative controls remove or unwrap them and must fail. The existing compiled route-chunk and asset smoke gates remain required.                                                                                                                 |
| A legacy alert-queue persistence suite was outside normal integration and used ordinary application tables | It now creates an isolated generated test schema before seeding, relies on schema-scoped teardown instead of application-row deletion, and joins the full integration chain and required-runner inventory. It verifies consent, scanner exclusion and durable delivery deduplication without sending email.                                             |
| Missing CI auth configuration could be mistaken for a route failure or tempt a bypass                      | Runtime checks fail explicitly when Clerk test keys are unavailable. No identity-header bypass or mocked production authorization was added. Contracts protect the CI step, test-mode isolation and missing-key failure.                                                                                                                                |

## Gates and budgets

- `pnpm check`: schema-history safety, zero-warning lint, independent formatting
  verification, strict types, required-suite discovery, selected critical-source
  coverage, unit/UI/contracts and negative controls.
- `pnpm check:integration`: isolated PostgreSQL contracts, required alert-queue
  persistence, service journeys and real-process shutdown/recovery.
- `pnpm check:http`: real running-API authentication and public tracking probes;
  localhost only, synthetic missing resources only, no customer pixel requests.
- `pnpm check:smoke`: running Preview delivery/readiness checks.
- `pnpm check:runtime`: freshly compiled web served by the real production web
  server, actual API authorization, isolated PostgreSQL, complete private-route
  probes, compiled/lazy assets, extension ZIP and document security.
- `pnpm check:all`: all the above, fail-fast. Runtime checks never substitute for
  the fast or PostgreSQL integration stages.

Every test body retains the enforced budgets:

| Layer       | Maximum nonblank, noncomment lines |
| ----------- | ---------------------------------: |
| Unit/UI     |                                 50 |
| Contract    |                                100 |
| Integration |                                150 |
| End-to-end  |                                200 |

Existing negative controls prove over-budget tests and skipped/focused tests
cannot produce a passing lint gate. No budgets or coverage thresholds were lowered.

## CI setup and remaining evidence

The GitHub runtime step requires valid **test-instance** `CLERK_PUBLISHABLE_KEY`
and `CLERK_SECRET_KEY` repository/environment secrets. The public key also supplies
the test web build. Values are not stored in source or printed by the gate.
Availability of those GitHub secrets and remote required-status/branch protection
has not been verified. Fork PRs without secrets will fail this step explicitly;
review code before any trusted rerun. Do not use `pull_request_target` to execute
untrusted changes with credentials.

The runtime gate refuses a production parent process. Its API child runs in test
mode only after schema isolation; production mode is set only for the web bundle.
It uses a generated `glyph_test_…` schema, loopback
ephemeral servers and bounded requests, and tears them down on completion.
Run it against development/disposable CI PostgreSQL only, never production.

Still not established by these gates:

- Live signed-in browser journeys or successful provider OAuth/reconnect flows.
- Real Gmail delivery, real-recipient image behavior or human identity.
- Production TLS, current published revision and published Companies behavior.
- Production backup restoration, production least privilege/RLS or remote branch
  protection. Prior production evidence must be verified independently.
- Whole-app branch coverage. Numeric thresholds apply only to the selected
  critical-source inventory documented in the testing canon.

Social API integration, automatic profile discovery and TikTok support remain
unimplemented product scope, not capabilities created by this test work.

## Verification recorded

`pnpm check:all` passed locally: 333 unit checks, 86 contract checks, 120 UI
checks, 17 gate negative controls, and 203 database/service/process checks.
The 223 HTTP checks passed against both the managed local API and the isolated
fresh-build runtime. These are overlapping runs, not 446 distinct scenarios.
Preview smoke and compiled web/chunk/ZIP/document-header gates also passed.
Focused runtime contracts subsequently confirmed production-parent refusal.

`pnpm audit --json` reported zero known advisories across all severities.
This is advisory-database evidence, not proof that dependencies are defect-free.
