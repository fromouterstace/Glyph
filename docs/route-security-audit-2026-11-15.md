# Route, API and path audit — November 15, 2026

## Scope and inventory

Reviewed frontend routes and aliases, Express API composition, parent/child
middleware ordering, request-origin checks, owner-bound services, public tracking
and booking endpoints, Clerk proxy boundaries and the production web server's
static-file/document fallback. The API source has 52 explicit method/path
declarations after this change; the frontend has 19 explicit route patterns.
These counts exclude implicit HEAD/OPTIONS handling, the Clerk proxy subtree
and static resource paths; they are not a count of all possible URLs.

No duplicate explicit API operation was found. Different HTTP methods sharing a
resource are intentional REST operations, not redundant handlers.

## Findings and remediation

### One-time OAuth callback accepted implicit HEAD

Express dispatches HEAD to a GET handler unless overridden. The Gmail consent
callback performs a state claim and code exchange, so HEAD must not invoke it.
A regression using valid isolated consent state reproduced a 303 response before
the fix. Added an explicit authenticated HEAD rejection: 405, `Allow: GET`, empty
body and no callback side effects. The regression also requires the same pending
state to complete normally with the following GET.

This affects Gmail/Calendar consent callback method semantics, not Clerk's
separate Google sign-in. No real authorization code or account grant was used.

### Mailbox child routes depended on sibling mount order

Contacts, Companies and native Gmail were registered after the mailbox router
and relied on earlier middleware traversal for shared mailbox protections.
The current order did protect them; this was not a demonstrated anonymous
data-access bypass.

Moved those mounts inside the mailbox router after its shared guard. Its
children now remain attached to their owning boundary if unrelated siblings are
reordered. Native Gmail retains its additional session/origin check. Library,
Calendar and Gmail-consent routers keep their own independent boundaries, so
Library does not acquire an accidental Gmail-connection requirement.

New integration fixtures mount only the owning router, prove authenticated
Contacts/Companies are reachable, and deny anonymous and cross-origin requests
before provider access. Existing owner-isolation tests continue to cover the
actual query/service paths.

### Route discovery silently merged duplicate declarations

The existing route-probe map could overwrite one declaration with another.
Discovery now rejects duplicate operation shapes, including renamed parameters,
case variants and optional trailing slashes under default Express matching.
An explicit HEAD override and GET handler are distinct operations and remain
valid. Uppercase variants of the Glyph namespace cannot escape private-route
discovery. Custom router matching options would require reviewing this contract.

### Unnecessarily broad system-router middleware

Scoped system response-cache middleware to `/glyph/system` instead of applying
it incidentally to every later sibling request. Other private routers retain
their existing private/no-store policy; no account cache protection was removed.

## Intentional paths retained

| Surface                                                      | Purpose and boundary                                                                                                     |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `/email`                                                     | Redirect-only compatibility alias to `/emails`; no alternate data API                                                    |
| `/system`                                                    | Redirect-only compatibility alias to `/settings/admin`; admin API authorization remains independent                      |
| `/app`, `/gmail`                                             | Different dashboard and Gmail workflow pages, not duplicates                                                             |
| `/healthz`, `/api/healthz`, `/api/readyz`                    | Different web-process, API-liveness and database-readiness responsibilities                                              |
| `/api/__clerk/*`                                             | Fixed-target identity-provider proxy, not an arbitrary upstream proxy or app-data route                                  |
| `/api/glyph/t/:token`, `/api/glyph/l/:token`                 | Deliberately public opaque-token tracking; HEAD does not record engagement; redirects allow HTTP/HTTPS destinations only |
| `/book/:token`, `/api/glyph/public/calendar/bookings/:token` | Public recipient booking capability; GET does not book, confirmation requires same origin and revalidation               |
| `/api/glyph/gmail/oauth/callback`                            | Signed-in, owner/session/origin/state-bound consent return; GET-only callback processing                                 |

The mailbox router also permits Express's automatic OPTIONS responses. A
development probe of `/api/glyph/contacts` returned only `GET, HEAD` and `Allow`,
with no account payload, no permissive cross-origin response header and
private/no-store plus nosniff. This is protocol metadata, not anonymous access to
the protected GET operation. Not every independently guarded router permits
unauthenticated OPTIONS; this audit does not treat their policies as identical.

## Security checks and evidence limits

- Dependency audit: zero findings across all severity levels; dependencies did
  not change in this audit.
- Post-fix static scan: complete, zero findings. A disconnected scanner attempt
  was retried successfully; it was not counted as a passing scan.
- Post-fix privacy/dataflow scan: zero findings.
- Existing HTTP tests discover private route declarations and exercise anonymous,
  invalid bearer and forged owner inputs rather than trusting UI navigation.
- SQL owner checks, parameter validation, private object generations and the
  production static-file allowlist were preserved, not replaced by route guards.
- API and production-document code set nosniff and anti-framing policies. HTTPS
  termination remains upstream; production origin checks require trusted HTTPS
  origins. The full script policy is still report-only, not enforced XSS proof.
- No fresh production RLS, runtime-role, TLS configuration, branch-protection,
  legal-compliance or backup-restore attestation is made by a source/route audit.
  See [safeguard status](safety-status.md) and
  [security activation](security-activation.md).
- Network/WAF throttling and public-endpoint load resistance were not established
  by these scanners or isolated authentication probes. Opaque tokens and
  request-origin checks are not substitutes for abuse-capacity controls.

No real email, provider booking, live tracking request or production data
mutation was performed to exercise these isolated regressions.

## Test stability issue uncovered during validation

The first full quality attempt exposed a pre-existing PDF-preview test race: it
waited for rendering to start, then clicked a button that legitimately stays
disabled until rendering completes. Updated that test to wait for the enabled
Next-page control before clicking. No PDF implementation, security restriction,
timeout, test-size budget or assertion was relaxed.

## Completed verification

The initial complete quality attempt stopped at that PDF test race. After its
fix, reran lint, formatting, frontend TypeScript and all 172 frontend cases,
then continued gate/integration/runtime validation rather than repeating
unchanged passing unit/contract suites.

- Documentation, source structure, API/workspace types, 472 unit checks and
  115 contracts passed.
- The rerun frontend suite passed all 172 cases; 19 gate controls passed.
- All 56 database/integrity/repair checks and the alert-queue fixture passed.
- Service coverage includes 234 cases across 21 files. The first service pass
  exposed a missing provider-account registration in the new OAuth fixture;
  corrected it to use the suite's account helper, then reran all 47 OAuth cases
  successfully. The other 20 files had passed without application changes.
- All 11 server-process checks and fresh compiled-runtime checks passed,
  including 277 HTTP/auth cases and smoke. Private-route discovery accepted the
  final registration set without duplicate declarations.
- Both managed app workflows restarted. Development health/readiness returned
  200; anonymous Contacts, Companies, Library and admin-summary reads returned
  401 with nosniff and private/no-store headers. Sign-in rendered correctly.

These are complementary runs over the final changes, not a claim that the first
`pnpm check:all` invocation passed. Scanner success and passing test cases do not
prove complete security or a numerical regression probability.
