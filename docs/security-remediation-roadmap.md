# Glyph security remediation roadmap

## Evidence boundary

### 2026-12-29 live follow-up: lost signals, proxy trust, CRM pause

After publication the live site served the new font policy and private routes
rejected anonymous requests. Readiness returned 503 because
`glyph_discord_deliveries` existed in neither development nor production. Each
open, click or reply was saved in one transaction with its Discord queue row, so
production held no such events after 2026-12-17 14:00 UTC although tracking
requests had been admitted. Those signals cannot be reconstructed from the
database. The reviewed version 34 table was applied to development, so the next
Publish creates it, and queueing now uses a savepoint.

Express first trusted one proxy hop. A live check after that publication showed
four appended forwarded entries, so visitors still shared proxy-keyed OAuth
rate-limit buckets; Express now trusts four. OAuth requests log only the number
of forwarded entries. This correction needs publication and a live re-check. The CRM
mirror is paused unless `GLYPH_SALESFORCE_CRM_SYNC=enabled`. These changes need
publication and a live re-check.

### 2026-12-29 app-wide network boundary review

The deployment metadata still reports public Autoscale. This audit did not
change deployment access, publish the workspace, alter production data or test
with real provider credentials. Recipient pixels/links, tokenized booking,
sign-in bootstrap and MCP OAuth discovery/authorization must remain reachable
from external clients for the current product to work. Private account routes
continue to require Clerk identity and owner checks; browser writes retain their
same-origin protections. Replit documents no published-deployment inbound IP
allowlist or per-host deployment egress firewall.

Workspace hardening now pins Google API fetches to the OAuth, Gmail and Calendar
origins and rejects redirects; Discord webhook sends require the approved HTTPS
hosts, path shape and default port. Browser uploads for Library and email
attachments validate Google Storage signed-URL origins, omit ambient cookies,
and reject redirects. Remote Google Fonts were removed and the enforced font
policy allows only same-origin fonts. The MCP sign-in return stays a relative
same-origin path, so the request Host header cannot choose its destination.
The HTML parser and sanitizer fixes were applied, along with compatible
transitive dependency updates.

Verification: the dependency audit reported zero known vulnerabilities, SAST
reported no findings, and HoundDog reported no vulnerabilities. `pnpm check`,
the isolated HTTP contract gate (576 tests), the Glyph suite (427 tests), the
complete MCP check, the Discord alert tests (5 tests), and the production
artifact build passed. An intermediate absolute sign-in redirect broke the MCP
browser test and was reverted before the final MCP run.
Preview rendering showed the sign-in page with local system fonts. Production
sign-in/browser compatibility remains unverified, and none of these workspace
results proves the changes are deployed.

### 2026-12-05 CSP, OAuth return, and HTTP edge re-check

The live published sign-in page was rendered with headless Chromium. Its current
report-only policy logged violations for Replit's injected
`replit-cdn.com/feedback-widget/widget.global.js` and `i.replit.com/script.js`,
plus the telemetry script's connection to `i.replit.com/api/send`. The app's
report-only candidate now allowlists those exact script and connection origins;
the enforcing policy is unchanged. This exception preserves platform-injected
feedback and telemetry, and is not proof that an authenticated sign-in,
Google/Claude OAuth, or all browser routes work under an enforced policy. Keep
the stricter policy report-only until those real browser flows are checked.
There is no CSP report collector.

The published unauthenticated MCP authorization endpoint returned a relative
same-origin `/sign-in` redirect and retained the authorization request for the
post-sign-in return. An isolated database integration test now carries a
registered-client request with an untrusted callback through the same-origin
sign-in return and confirms the authenticated server rejects it without
redirecting to that callback. Existing integration tests separately exercise a
valid S256 authorization-code exchange. This does not prove a real provider
login in a signed-in browser; no account credentials were used.

On 2026-12-05, `http://glyph.rocks/` returned `301` to
`https://glyph.rocks:443/`. The environment's internal DNS route initially
refused the alias's port 80 connection. A subsequent check using public DNS
and `curl --resolve` against that public address, retaining the exact hostname,
returned `301` from `http://glyph-mail.replit.app/` to
`https://glyph-mail.replit.app:443/`. Both public hosts therefore had observed
HTTP-to-HTTPS redirects; the earlier internal refusal was not evidence about
the public edge. Both HTTPS deployment origins also passed
`pnpm check:published`. A local Chromium document carrying the updated
report-only policy and loading both injected scripts rendered successfully
with zero CSP violations. That isolated probe is not a whole-app or
authenticated browser compatibility test.

These are point-in-time workspace and deployment observations. The CSP
allowlist change still needs publication and a fresh browser check. This
re-check did not publish or change provider credentials.

### 2026-12-05 Settings security monitoring

Settings now includes owner-private security checks and paginated sign-in-provider
session history. The API exposes only that account's latest provider-observed
session IP/device metadata, MFA and primary-email verification, concurrent-session
count, current-session impersonation, retained Glyph session/administration-denial
counts and unrevoked, refresh-valid MCP grant count. IPs are not original-login
attestations and Glyph does not persist them. Provider retention limits history.
Neither another signed-in user nor an administrator gets another account's
session details through this API.

The session list also offers a confirmed, per-active-session **Log out** action.
The current session uses Clerk's browser sign-out with that specific session
and a base-aware sign-in return. Other sessions use an authenticated,
same-origin-only API that resolves the opaque fingerprint in the owner's
bounded history page, rechecks ownership/status, and confirms provider
revocation. A shifted history page fails safely and asks for a refresh.
Ended sessions have no logout action. Errors never claim success or retry
automatically. Provider session invalidation can take time to propagate to
another device; this is not a guarantee of immediate token invalidation.

Monitoring is not a takeover detector or automatic incident response. Failed
sign-ins, password/email change feeds, breach detection and security alert
delivery remain explicitly unmonitored. Session logout does not rotate
credentials, disconnect Gmail, revoke separate MCP grants, or change
authentication settings. Workspace checks do not establish production
deployment or a complete security audit.

### 2026-12-05 dependency and MCP hardening

The endpoint/header audit observed `nosniff` on all 40 HTTPS responses checked,
HSTS on both published HTTPS hosts, canonical HTTP-to-HTTPS redirects, and
anonymous rejection on the sampled private APIs. These observations do not
constitute authenticated cross-account or exhaustive endpoint penetration tests.
Port 80 on the legacy deployment hostname was unreachable from the audit
environment, so its redirect remains unverified.

Workspace remediation updates the MCP SDK, Clerk proxy dependency and lint
tooling, and refreshes the vulnerable XML parser and glob-matching transitives.
MCP now explicitly caps tool arguments at 10,000 combined array elements/object
members, in addition to the existing 512 KB JSON limit and account budgets.
Bearer authentication additionally requires the token's resource to match
Glyph's MCP URL. The provider already returns the token's stored resource.
Regression checks exercise both bounds and wrong-resource rejection.
The workspace dependency re-scan reported zero known vulnerabilities. TypeScript,
lint, formatting, unit/frontend/contract checks and the MCP integration suite
passed; the final quality-gate checks passed separately after the combined
command reached its execution timeout. The API rebuilt and restarted, and
Preview's public page and anonymous API/header checks remained functional.

The broader document loading policy remains report-only pending compatibility
evidence. Existing HTTPS, no-sniff, framing, origin, owner and consent protections
remain unchanged. Workspace changes require publishing and fresh live checks
before they can be described as deployed remediation.

Finding/status entries below retain their recorded dates. Use
[safeguard status](safety-status.md) and the [documentation map](index.md) for
current policy and evidence requirements. Do not treat an old “verified” or
“not published” entry as a fresh statement about the deployed app.

**Earlier published posture:** See the
[2026-11-08 security/HTTPS audit](security-https-audit-2026-11-08.md).
The verification section below is the historical 2026-11-05 snapshot, not a
current production guarantee. Post-publish probes on 2026-11-08 at
21:30:24Z–21:30:35Z passed on both published origins, including document GET/HEAD
security policies, TLS/HSTS, database readiness, built assets, extension ZIP,
anonymous account-API rejection and invalid-token tracking delivery.
The [header-delivery implementation](html-security-header-delivery.md) now replaces
production static serving with a header-capable web process and build/smoke gates.
The production HTML-header delivery gap is resolved based on those external
responses, not merely workspace tests or publishing metadata. Real-browser
sign-in, Google OAuth and actual Gmail recipient delivery remain separate
acceptance items; the HTTP probes do not establish them.

**Workspace status:** Sections 0–7 have workspace implementation or
documentation evidence; Section 4 is now implemented and verified in the
workspace. Phase 8 read-only preflight is complete. The header-serving remediation
has now been published by the user and observed working externally. This does
not assert that every roadmap phase or provider-dependent acceptance item has
been verified in production.
**Basis:** Manual security audit dated 2026-11-05  
**Audience assumption:** The person implementing the work and anyone reviewing
security priorities.  
**Planning assumption:** Work is sequenced by risk and dependency, not calendar
date. No team capacity, deadline, or rollout window has been estimated.

## Verified authentication and HTTPS posture

Checked against the published deployment `https://glyph-mail.replit.app` on
2026-11-05, in addition to source review:

- Deployment metadata reports the app is deployed with **public** visibility.
- The web shell and routes `/`, `/app`, `/emails`, `/activity`, `/settings`,
  `/gmail`, `/sign-in`, and `/sign-up` return HTTP 200 without a session. The
  browser UI uses read-only/empty states when signed out; the dashboard routes
  are not themselves gated behind a sign-in redirect.
- Anonymous production API probes returned only read-only zero totals, empty
  message/activity lists, default preferences, and a generic unconnected status.
  A fabricated message detail returned 404. An anonymous native-prepare write
  returned 401. Source middleware requires a Clerk user, same-origin request,
  and matching verified mailbox for mutations; owner-specific reads use the
  authenticated user. These checks found no anonymous account records in the
  probes, but do not replace an exhaustive test of every API response and
  authorization branch.
- Health and token-based pixel/redirect endpoints are public. The tracking
  endpoints must remain reachable without a logged-in recipient; they use
  opaque tokens instead. The Clerk frontend API proxy is also publicly
  reachable by design.
- The published site answered over TLS with certificate verification success
  and returned `Strict-Transport-Security: max-age=63072000; includeSubDomains`.
  A connection to the HTTP port (80) was refused from the audit environment, so
  an HTTP-to-HTTPS redirect response could not be observed. HTTPS operation is
  confirmed; redirect behavior is not independently confirmed.
- Before the Phase 6 changes were published, `/`, `/app`, and `/sign-in`
  returned HSTS but no Content-Security-Policy, Referrer-Policy,
  Permissions-Policy, X-Content-Type-Options, or X-Frame-Options. `/api/healthz`
  also exposed `X-Powered-By: Express`. The public Clerk environment endpoint
  returned 200 with security headers, duplicate HSTS values, and the Express
  fingerprint. These are observations of the currently published build, not the
  new workspace configuration.

**Conclusion:** No, the entire app is not behind authentication. The private
data mutations and returned account data appear protected by session and
ownership checks, while the UI shell, sign-in/sign-up, sanitized anonymous
read-only responses, health check, Clerk proxy, and recipient tracking routes
are public. HTTPS is confirmed for the published hostname and HSTS is present;
the port-80 redirect behavior remains unverified.

**Workspace follow-up:** Phase 2 below now requires sign-in for private app
screens and account-data APIs. It has not been published, so the live deployment
still matches the posture recorded above until a release is published.

Do not put authentication in front of recipient pixel or redirect requests:
Gmail and other recipient clients cannot sign in to Glyph, so that would break
tracking. If “the entire app behind auth” means every route on the same host,
that requirement conflicts with public email tracking. The safe architecture
would require a separate, publicly reachable tracking origin/service and a
private authenticated dashboard origin, plus careful verified-origin and
database/token ownership design. Treat that split as a product/architecture
decision, not an assumed quick hardening change.

## Goal

Reduce the confirmed confidentiality risk and the extension trust-boundary risk
first, then limit abuse and unbounded resource consumption, and finally close
deployment-hardening gaps. Preserve the existing product rules while doing so:

- Require sign-in for private dashboard screens and all account data, while
  documenting and testing the minimum necessary public exceptions.
- Associate each user's messages, activity, settings, Gmail state, and dashboard
  data with that authenticated user's stable identity; sign-in is required before
  any of that data is queried or displayed.
- Serve the dashboard, connection, and new tracking URLs only over HTTPS; retain
  the public tracking paths required by recipient mail clients.
- Gmail remains responsible for native Send.
- Private message access stays authenticated, mailbox-verified, and owner-scoped.
- Public pixel and redirect endpoints remain usable by recipient email clients.
- Signal events remain truthful; abuse controls must not silently fabricate,
  deduplicate, or mislabel pixel loads.
- Bcc identities stay private in public activity and notifications.
- Do not send real test mail, use customer tokens, or change production data as
  part of routine tests.

## Priority sequence

| Order | Workstream                                        | Audit issue                                                                      | Priority                 | Current evidence/status                                                        |
| ----- | ------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------ |
| 1     | Safe error reporting                              | SEC-02: SQL parameters and private values in error logs                          | Immediate                | Workspace verified; production/historical log review pending                   |
| 2     | Authenticated dashboard and public-route policy   | SEC-10: private UI is publicly served; define and enforce intentional exceptions | High                     | Workspace verified; not published                                              |
| 3     | Trusted extension-origin enrollment               | SEC-01: compose data can be sent to a user-approved hostile origin               | Immediate                | v0.5.0 workspace package; installed-extension rollout not verified             |
| 4     | Public tracking abuse controls                    | SEC-03: valid tokens can generate unbounded events and work                      | High                     | Development PostgreSQL verified; production schema/edge behavior pending       |
| 5     | Bounded, owner-scoped data access                 | SEC-05: full histories loaded before limits and filtering                        | High                     | Workspace implemented and verified; not published                              |
| 6     | Connector identity and cache isolation            | SEC-04: stale mailbox authorization after reconnect                              | High                     | Workspace verified; controlled live reconnect pending                          |
| 7     | Proxy, origin, and browser hardening              | SEC-06, SEC-07, SEC-08, and confirmed HTTPS/HTTP redirect verification           | After behavior contracts | Workspace verified; published headers/Clerk/edge validation pending            |
| 8     | Documentation reconciliation and release evidence | SEC-09 and deployment verification gaps                                          | Before release sign-off  | Workspace documentation reconciled; no new published-release evidence recorded |
| 9     | Controlled production release and closeout        | Verification of shipped remediations and residual risks                          | Final gate               | Section 4 verified in workspace; release awaits approval                       |

Orders 4–6 can proceed in parallel after their API/data contracts are agreed.
Workstream 7 depends on documenting the real preview, published-domain, and
proxy behavior so hardening does not break legitimate Clerk or extension flows.
Release verification follows all changed workstreams.

## Workstreams and completion criteria

### 0. Gate private dashboard screens and codify public exceptions

**Risk addressed:** SEC-10, identified during published-route verification.

**Status:** Implemented and verified in the workspace on 2026-11-05; not yet
published. The private-route UI and account API checks pass, including direct
deep links and anonymous HTTP requests. Successful sign-in and sign-up now force
the Gmail instructions page (`/gmail`) as the landing destination.

**Implementation**

- Add a route-by-route access policy for the frontend, API, Clerk proxy, health
  endpoint, and pixel/redirect routes.
- Require sign-in before rendering `/app`, Emails, Activity, Settings, and Gmail
  account screens or requesting their private account data. Unauthenticated
  visitors must be redirected to sign-in or shown only the explicitly approved
  marketing/landing page—not an account dashboard populated with placeholder or
  another user's data.
- Key each user's messages, links, events/activity, settings, notification
  preferences, and Gmail sync state to the stable authenticated user ID. Derive
  that ID from the validated server session, never from request parameters,
  submitted fields, or email address alone.
- Require authentication on private account-data read and write APIs. Prefer an
  explicit 401/403 for unauthenticated private reads rather than presenting an
  empty account response as though sign-in were optional. Preserve owner-scoped
  predicates on every message, nested event/link, setting, and aggregate query.
- Clear user-scoped client caches and extension notification/sync state when
  identity changes; a session switch must not briefly display the previous
  user's data.
- Keep sign-in/sign-up reachable so users can authenticate; decide explicitly
  whether the marketing/landing page remains public.
- Continue enforcing authorization and owner isolation on the server. A
  frontend route guard is not a replacement for API authentication.
- Keep only necessary public API responses: health, Clerk auth protocol, and
  opaque-token pixel/redirect paths. Anonymous account-data endpoints should
  return 401/403; never return account-specific records or preferences.
- Keep new tracking origins HTTPS-only and owned by the same deployment/data
  store. Verify the published edge's HTTP behavior and HSTS on every published
  host.
- The legacy Gmail connector is shared by the project and authorizes mailbox
  operations only for a signed-in user whose verified email matches that
  connected mailbox. Personal Gmail OAuth now has separate owner-scoped grants,
  encrypted storage, and authorization-isolation regressions in the workspace;
  see [Personal Gmail connections](gmail-per-user-oauth.md). Publishing and a
  controlled Google consent/send/reply check are still required before claiming
  production rollout is verified. Retain per-user record ownership either way.
- Do not require sign-in for recipient tracking requests. If every route on the
  dashboard host must be private, scope a separate public tracking origin/service
  design before implementation.

**Acceptance criteria**

- An unauthenticated browser cannot view `/app`, Emails, Activity, Settings, or
  Gmail account data; it is redirected to sign-in or sees only the explicitly
  approved public landing page.
- Every private account-data read and mutation API rejects unauthenticated
  requests with 401/403 before querying or changing private records.
- Two authenticated users can each retrieve their own messages, activity,
  settings, and aggregates; neither can retrieve the other's records, including
  through nested links/events, filters, pagination, sync results, or client
  cache after a user switch.
- Record ownership comes from the authenticated server identity and is enforced
  in PostgreSQL queries and mutations, not only in frontend visibility.
- Gmail actions fail closed unless the user is authorized for the currently
  connected mailbox. Independent mailbox support is not claimed until its
  connector design and cross-user isolation tests are complete.
- Public pixel GET still returns the expected image without a sign-in redirect;
  public link tracking still reaches its stored destination; neither response
  exposes account data.
- Automated route inventory tests fail if a new protected UI/API route is added
  without an access classification.
- Every published hostname serves valid HTTPS and the approved HSTS policy. A
  direct HTTP request is observed to redirect to HTTPS or fail closed at the
  edge; no application/API content is served over cleartext HTTP.
- If deployment visibility is changed from public, a fresh recipient-side
  tracking check proves the public pixel and redirect paths remain reachable.

**Release gate:** verify anonymous and signed-in flows on the published app,
including the recipient-facing public tracking paths, before changing deployment
visibility or applying a blanket authentication rule.

### 1. Stop logging sensitive exception contents

**Risk addressed:** SEC-02, reproduced with synthetic values.

**Status:** Implemented in the workspace and verified on 2026-11-05. The API
workflow restarted; 95 unit tests, 41 extension/source checks, 18 UI tests,
6 gate controls, 18 PostgreSQL contracts, 38 service tests, 20 HTTP contracts,
and the production build passed. Production deployment and historical log
exposure have not been changed or reviewed.

**Implementation**

- Introduce a centralized safe error serializer for API and provider failures.
- Log a request ID, operation, status/classification, and allowlisted error
  identifiers only. Do not serialize raw exception messages, stacks, SQL,
  parameter arrays, provider responses, or arbitrary `cause` values.
- Preserve useful failure diagnosis through safe error classes and controlled
  codes, not private message content.
- Apply the serializer consistently to route handlers, middleware, tracking
  failures, native sync, proxy failures, and startup errors where relevant.

**Acceptance criteria**

- Synthetic errors containing message bodies, email addresses, SQL parameters,
  tracking tokens, cookies, and provider payloads produce no matching substrings
  in captured logs, including nested causes.
- Request correlation and safe error categories remain available.
- A test exercises the actual Drizzle error serialization path, not only a
  standalone redaction helper.
- Failure still returns a controlled response and does not change email-send
  retry behavior.

**Release gate:** logging regression tests and the full quality suite pass.
Review access and retention of historical logs separately; do not copy any
historical sensitive data into test fixtures or this roadmap.

### 2. Establish trust before the extension shares compose data

**Risk addressed:** SEC-01.

**Implementation**

- Decide how the extension recognizes an approved Glyph deployment independently
  of the endpoint's own claims.
- Bind the trusted deployment identity to the permission-grant and connection
  flow. Reject unrecognized origins before injecting the bridge or transmitting
  compose content.
- Keep preview blocking, least-privilege optional host access, exact-origin
  response validation, and extension reload recovery.
- Define how legitimate future custom domains or deployment changes are reviewed
  and enrolled; do not substitute a permissive hostname suffix rule.

**Acceptance criteria**

- A hostile HTTPS host cannot convince the extension to send it recipients,
  subject, body, or tracked URLs merely by returning a successful connection
  response and same-origin tracking URLs.
- A legitimate configured published Glyph origin can connect and prepare
  tracking.
- Preview and lookalike domains are rejected before permission expansion,
  bridge registration, or compose-data transmission.
- Changing an origin requires the intended explicit trusted enrollment and
  clears origin-scoped notification/sync state as appropriate.
- Tests cover hostname lookalikes, user-info, ports, paths, redirects, malformed
  URLs, spoofed connection responses, and stale stored origins.

**Release gate:** review the origin trust model and browser permission diff
before packaging. Update the installed extension version and provide an explicit
user-facing upgrade/reconnect path; publishing the web app alone does not update
an installed extension.

**Workspace status (2026-11-05):** Implemented as extension v0.5.0. The popup,
background bridge, and manifest now permit only `https://glyph-mail.replit.app`.
Untrusted stored origins are removed on extension update/startup, and a stale
origin is rejected before compose data reaches the bridge. The package and
upgrade instructions are generated in the workspace; this does not update an
already installed extension or publish the setup-page changes.

### 3. Add abuse controls without falsifying engagement

**Risk addressed:** SEC-03.

**Workspace status (2026-11-05):** Implemented and burst-tested against the
development PostgreSQL database. Atomic message-scoped budgets cap pixel events
at 120 per fixed 60-second window and 2,000 per UTC day, click events at 300 per
60-second window and 5,000 per UTC day, and Gmail Sent reconciliation at one
check per 5-second window and 50 per message per UTC day. Throttled pixels still
return the transparent image; throttled links still redirect; neither creates
an extra event or provider check. The development schema was updated. Production
schema/app and published-edge behavior have not been updated or verified.

**Implementation**

- Set a documented budget for tracking requests and expensive native Sent
  reconciliation, considering multiple API processes and shared Gmail quotas.
- Prefer shared/durable enforcement at an appropriate boundary; process-local
  counters alone are not a reliable global limit.
- Bound concurrent database/provider work and add operational metrics for
  rejected, delayed, or degraded requests without logging tokens or recipient
  identifiers.
- Keep the pixel response useful to email clients and tracked-link redirects
  functional when possible. State clearly what a throttled request means.

**Acceptance criteria**

- Repeated requests with one valid test token cannot cause unbounded database
  event writes or unbounded provider calls.
- Distinct eligible requests that are accepted remain distinct persisted events.
- Rejected or dropped requests are not represented as recorded loads.
- Clicks and replies never create opens; scanner classification does not become
  recipient identity.
- Controls behave consistently across concurrent requests and, where applicable,
  multiple service instances.
- Tests cover thresholds, retry/backoff behavior, recovery, and honest event
  counts without making requests to production or customer tokens.

**Release gate:** load test the bounded behavior in an isolated environment and
verify the real published edge's limits separately.

### 4. Bound history queries and summary computation

**Risk addressed:** SEC-05; limits the impact of event amplification.

**Status:** Implemented and verified in the workspace on 2026-11-05; not
published. Messages, message signal history, and activity now use database-side
filters and bounded pages. Overview totals and chart windows are aggregated in
PostgreSQL rather than materializing an owner's full history in application
memory.

**Implementation**

- Message and activity lists use 50-row pages (maximum 100), deterministic
  timestamp-plus-ID ordering, database-side search/status/type filters, and
  offsets capped at 10,000. Message signal trails use bounded 50-row pages.
- Preserve owner predicates in every message page, event page, activity join,
  aggregate, and bulk read update.
- Overview counts and 14-day charts use PostgreSQL aggregates; message summaries
  and per-link clicks are aggregated in the database.
- Owner/time indexes support the page ordering and filtering. Service tests
  verify their presence and exercise bounded pagination; production query plans
  have not been measured.
- The API and UI expose page ranges, all-time totals, and the 10,000-offset
  browsing cap. Older records remain stored and included in all-time aggregates.

**Acceptance criteria**

- List/activity endpoints have stable bounded page sizes and deterministic
  cursors or ordering.
- Summary totals remain correct without reading all historical event rows into
  application memory, including histories larger than one page.
- Cross-owner service tests prove pagination, counts, filters, and event pages
  never expose another owner's records.
- Service tests assert bounded response sizes, deterministic ordering, and the
  required PostgreSQL indexes.
- UI clearly distinguishes page ranges, filtered totals, and all-time message
  totals, and explains the navigation cap.

**Workspace verification:** `pnpm check:all` passed on 2026-11-05: 95 unit,
45 extension-contract, 24 UI, 7 quality-gate, 21 PostgreSQL-contract, 60
service-integration, and 24 HTTP-contract tests (276 total), along with lint,
formatting, TypeScript, and artifact builds. Service tests cover histories
larger than a page, owner isolation, stable ordering, and required indexes.

**Remaining release checks:** production-scale query plans and latency have not
been measured. Review the index-definition changes in the production schema
diff before publishing, then monitor query latency. Do not apply a production
schema change without explicit approval.

### 5. Bind authorization and sync caches to the active mailbox

**Risk addressed:** SEC-04, conditional on connector account change.

**Status:** Implemented and verified in the workspace on 2026-11-05. The
controlled production reconnect/release gate remains outstanding; no live
connector switch was performed.

**Implementation**

- Define a stable, non-secret connector identity or revision that can distinguish
  mailbox changes.
- Scope profile, authorization, Sent-candidate, and reply-metadata caches to that
  identity; invalidate them when the connector changes.
- Recheck the currently connected mailbox identity before sensitive mailbox
  operations when cache identity cannot be trusted.
- Fail closed on identity mismatch or connector uncertainty; do not disclose
  mailbox addresses or continue sync using stale identity.

**Acceptance criteria**

- A deterministic test switches the mocked connector from mailbox A to mailbox B
  while caches are warm.
- User A cannot read, sync, or act on mailbox B after the identity change; user B
  is not granted access based on A's cached decision.
- Cached Sent/reply candidates cannot cross mailbox identities.
- Provider failure or unknown identity is reported as unavailable/partial, not
  as authorized success or a confident no-reply result.
- Existing single-mailbox operation and mailbox-read budgets remain intact.

**Release gate:** controlled reconnect test, auth/owner regression suite, and a
clear reconnect recovery path.

### 6. Harden proxy, origin, and browser boundaries

**Risk addressed:** SEC-06, SEC-07, SEC-08. These are hardening items; the audit
did not reproduce a CSRF or Clerk authentication bypass.

**Status:** Implemented and verified in the workspace on 2026-11-05. The
published response-header and Clerk sign-in checks must be repeated after
publishing; the known live measurements above are from the pre-change build.
Restrictive script CSP and Clerk authorized-party restrictions remain deferred
until preview and custom-domain compatibility can be verified.

**Implementation**

- Document trusted proxy behavior and public origins; validate full normalized
  origins against explicit trusted values for browser writes.
- Reject ambiguous forwarded host/protocol values and test how the actual Replit
  edge supplies them.
- Consider explicit Clerk authorized-party restrictions only after confirming
  preview and published/custom-domain behavior.
- Bound Clerk proxy buffering, add timeouts, and return controlled errors on
  overflow or upstream abort.
- Inspect effective published response headers. Add compatible CSP,
  frame-ancestor, Referrer-Policy, Permissions-Policy, and HSTS only where
  deployment requirements are understood. Disable unnecessary Express
  fingerprint headers.
- Workspace implementation: browser writes and the Clerk proxy accept only a
  single unambiguous forwarded host/protocol; browser Origin must exactly match
  that normalized request origin. Express does not enable blanket proxy trust.
  Production requests are additionally limited to the currently verified
  `glyph-mail.replit.app` origin; a custom domain requires an explicit allowlist
  change and auth verification.
  Chunked Clerk responses are capped at 1 MiB; length-known assets stream
  without buffering. Proxy deadlines are 10 seconds upstream and 15 seconds
  overall. API response headers set frame-ancestor/object/base restrictions,
  Referrer-Policy, Permissions-Policy, MIME sniffing protection, and frame
  protection. Static response-header rules were added to `.replit`; because the
  current deployment is Autoscale with a static web artifact, verify those
  rules affect the public HTML responses before calling them effective. HSTS is
  already supplied by the published edge.

**Acceptance criteria**

- Legitimate development/preview and published authentication flows continue to
  work as intended; untrusted origins and ambiguous forwarded headers fail
  closed.
- Tests use browser-realistic requests; forged curl-only headers are not treated
  as proof of a browser exploit.
- Proxy tests cover chunked response success, oversized response, timeout,
  upstream abort, HEAD/204/304, and Clerk asset compatibility.
- Published headers are measured and recorded without assuming local headers
  represent the production edge.

**Release gate:** verify the deployed preview/custom-domain and Clerk behavior
before enforcing restrictive browser policies.

### 7. Reconcile product/security documentation and record evidence

**Risk addressed:** SEC-09 and audit limits.

**Status:** Workspace documentation and user-facing copy reconciled on
2026-11-05. The published deployment is unchanged; no release evidence was
added to `docs/regression-release-log.csv`, and the less-than-1% regression rate
remains unknown.

**Implementation**

- Remove the stale one-recipient-only instruction where it conflicts with the
  currently supported native Gmail To/Cc/Bcc workflow.
- State consistently that a shared message body has aggregate pixel and click
  signals, not per-recipient attribution. Do not promise that replies prove opens.
- Link the security roadmap and audit from the project-facing guidance.
- Keep confirmed code changes, proposed work, and production verification
  separate; do not label a proposal as fixed.
- Record only sanitized release evidence: version, environment, UTC window,
  observed behavior, and regression result. Never record addresses, bodies,
  tokens, cookies, or credentials.

**Acceptance criteria**

- The project entry point, Glyph canon, extension README, and UI labels agree on
  recipient support, Bcc privacy, signal meaning, and extension trust.
- Every roadmap item is marked proposed, in progress, verified, or deferred with
  evidence; an open item is never described as remediated.
- A controlled production verification is performed only with explicit
  authorization and test-owned accounts/content.
- The less-than-1% regression target remains **unknown** until enough comparable
  releases have been observed over a defined window.

**Workspace evidence:** Full quality, integration, HTTP, and artifact-build gates
passed on 2026-11-05 after these documentation/UI-label changes. This verifies
the workspace only; it is not a production release or a regression-rate sample.

### 8. Controlled production release verification and closeout

**Purpose:** Verify the published build after the workspace remediations are
released, then record sanitized evidence and residual risks.

**Status:** The full workspace release gate passed on 2026-11-05. Read-only
production preflight was completed at `2026-11-05T21:45:07Z`; production release
remains blocked pending approval. The deployment service reports an active
public Autoscale deployment at `https://glyph-mail.replit.app` with a
successful current build. No workspace remediation has been published, and no
production schema or customer data was changed.

**Read-only production observations**

- The public SPA shell returned HTTP 200 for `/`, `/app`, `/emails`, `/activity`,
  `/settings`, `/gmail`, and `/sign-in`. A 200 from these paths only confirms
  that the shell is served; it does not prove the signed-in UI or route guard.
- Anonymous `GET /api/healthz` returned 200. Anonymous account reads for
  `/api/glyph/overview`, `/api/glyph/messages`, `/api/glyph/activity`, and
  `/api/glyph/settings` returned 200. The overview was marked read-only with
  zero sent, pixel, and click totals; message and activity lists were empty.
  The settings response exposed only its preference field names in this audit.
  This is the older deployed behavior, not the current workspace contract,
  which requires unauthenticated account-data API requests to return 401/403.
- The inspected HTML and health responses included HSTS. The health response
  still exposed `X-Powered-By: Express`; CSP, Referrer-Policy,
  Permissions-Policy, X-Content-Type-Options, and X-Frame-Options were not
  observed on those responses. This confirms the Phase 6 workspace headers have
  not yet been verified on the published edge.
- No pixel token was requested, no event or other production data was written,
  no email was sent, and no publish or database migration was performed.

**Blockers and release gate**

- Publish the reviewed workspace changes only after explicit user approval.
  Review the database index-definition changes in the Publish schema diff;
  publish applies the approved development schema to production. No production
  schema mutation was performed during this work.
- Use only test-owned sender/recipient accounts and content for a controlled
  Gmail extension → Sent confirmation → pixel/link request → reply check. Do not
  use customer tokens, recipients, or messages. A pixel count is recorded only
  when an eligible request is actually committed; never synthesize an open from
  a click, send, or reply.
- After publishing, verify signed-out and signed-in routes, anonymous API
  rejection, the public token-based pixel/redirect exceptions, extension origin
  trust, Clerk compatibility, and actual response headers at the deployment
  edge. Record the UTC observation window and sanitized outcomes only.
- Keep the regression percentage **unknown** until enough comparable releases
  complete the defined seven-day observation window.

## Cross-cutting engineering gates

Every security workstream must:

1. Add a focused failing regression test before the fix.
2. Test the actual boundary: PostgreSQL for persisted behavior, HTTP for route
   contracts, and real extension source for origin and caller checks.
3. Assert both allowed and denied behavior, including rightful-owner success.
4. Use deterministic clocks and isolated identities; never use production
   credentials, customer tracking URLs, or live customer mail.
5. Keep request logs free of body text, addresses, tokens, cookies, and
   credential-bearing URLs.
6. Run relevant unit, integration, HTTP, coverage-inventory, lint, format,
   typecheck, and build gates once per coherent change.
7. Review all generated API artifacts and extension package contents when their
   source contracts change.
8. Verify deployed behavior separately; local tests do not prove Clerk edge,
   Gmail proxy, or published-host behavior.

Coverage percentages measure the selected critical-source inventory, not
security completeness. Clean automated scanners are useful evidence, not a
substitute for the adversarial tests above.

## Deferred / out of scope

- Per-recipient pixels or link attribution in a shared native Gmail send. This
  requires a separate product decision and individualized delivery design.
- Changing email sending, Gmail permissions, authentication provider, or
  production schema as part of roadmap documentation.
- Claiming a penetration test, security certification, zero-risk status, or a
  measured regression rate without the corresponding evidence.
- Automatically purging historical data or changing retention/export promises;
  those require a separate reviewed product and data-lifecycle decision.

## Tracking status

This document is a proposed plan, not a set of completed fixes or a task queue.
Update status and link the focused tests, release checks, and review evidence as
work is completed. Preserve the dated audit as the original assessment rather
than rewriting its findings to imply they are current or already fixed.
