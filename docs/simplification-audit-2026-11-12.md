# Complexity, redundancy and dead-code audit — November 12, 2026

## Scope and evidence

The initial compiler-assisted import scan examined 389 owned JS/TS modules in
the app, API, extension, libraries, sandbox and test/tooling directories.
Generated output, installed dependencies and build output were excluded.
Literal static imports, reexports and lazy imports were resolved with each
project's TypeScript configuration, including aliases.

An ESLint modified-complexity inventory measured 2,425 non-UI functions across
source, extension and tooling/test code. The largest measured complexity was 20,
within the existing enforced ceiling. This is not a proof that every algorithm
is optimal. An exact nontrivial function-body scan found no further identical
function declarations in app/API source; it does not detect all semantic
duplication, callbacks or repeated JSX.

## Simplifications implemented

- Removed 45 unreachable production UI scaffold components and the mobile hook
  used only by the unused sidebar. This removed approximately 5,100 scaffold
  lines without removing a reachable feature. The sandbox's reusable component
  library was retained.
- Removed 35 unused direct dependency declarations from Glyph. Most packages
  remain legitimately used by the sandbox; this is not a claim that 35 packages
  vanished from the workspace or that bundle size fell by a corresponding amount.
  Retained implicit CSS/test dependencies and required Tiptap peers.
- Consolidated identical Contacts/Companies debounce, normalization, page reset
  and timer cleanup into one directory-search hook. Consolidated their matching
  pagination controls while preserving labels, test IDs, offsets and busy states.
- Removed a redundant company metadata wrapper.
- Removed a mailbox-email wrapper used only by tests; the same connector failure
  and identity-cache tests now call the actual mailbox-context boundary.
- Removed the unused in-memory inbox presenter and its unused array-reduction
  branch. Production already obtains SQL signal summaries. Projection unit tests
  now exercise the shipped summary contract, with a service regression proving
  real message summaries exclude scanners and other messages/owners. Bcc privacy,
  timestamps and confirmed-send semantics remain covered.

## Regression prevention

`pnpm check:structure` is mandatory in the existing quality/build chain. It
detects unreachable Glyph production source files through a compiler-resolved
graph, using the app entrypoint plus all owned sources outside Glyph's production
tree as conservative consumers (including test/config/tooling and library/sandbox
roots).
It rejects opaque production imports and glob loading until the graph explicitly
supports them, rather than silently reporting complete coverage.

The gate is intentionally conservative: a test reference can retain a module.
It does not prove every export is used in production or automatically delete
anything. Generated/public library exports, Chrome manifest entrypoints, command
entrypoints and the sandbox library are not production-app orphan candidates.

New regression cases cover lazy/type/side-effect imports, unreachable cycles,
missing entrypoints, opaque imports, search lifetimes and shared pagination.
Negative controls verify that an orphan-source failure stops the quality chain.
Existing complexity/depth limits, strict unused-local checks, discovery,
coverage and 50/100/150/200 test-body budgets were not weakened.

## Preserved boundaries

No database schema, production data, ownership/authentication policy, Gmail
authorization flow, delivery retry policy or canonical origin was changed.
The active legacy Gmail connector adapter is not dead code and remains intact.
Higher-complexity MIME, send/recovery and scanner handling were not rewritten
solely to improve a metric. These paths contain behavior and safety obligations,
not disposable branches.

This is a scoped structural/refactoring audit, not a claim of zero remaining
dead exports, zero duplication, exhaustive semantic proof or quantified
regression probability.

## Verification recorded

`pnpm check:all` passed after the cleanup:

- 348 unit checks, 86 contracts and 127 UI cases.
- 19 gate negative controls.
- 204 isolated database/service/process checks, including the new real-summary
  scanner and ownership regression.
- 223 HTTP checks against the managed app, repeated against fresh isolated
  runtime output; these are overlapping cases, not 446 unique contracts.
- Preview smoke, fresh production web output, route chunks, extension ZIP and
  HTML-security checks.
- Documentation, source reachability, zero-warning lint, formatting, types,
  mandatory discovery and selected critical-source coverage.

The post-cleanup reachability scan covered 350 owned modules and retained all
63 Glyph production source files through conservative roots. The full workspace
dependency audit reported zero known advisories. Both app workflows restarted
successfully; the unauthenticated Companies route rendered the expected sign-in
wall. The changed directory interactions were verified by component tests, not
by claiming an authenticated browser run.

No real email was sent and nothing was published. Isolated test fixture writes
are not production/customer-data changes. No production restoration, remote
branch-protection, live provider or published TLS verification is claimed here.
