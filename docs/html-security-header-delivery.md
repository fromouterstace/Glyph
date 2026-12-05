# Production HTML security-header delivery

## Decision

Serve production Glyph documents and public assets through the small Express web
service, rather than the artifact's static serving mode. The artifact's `/` path,
port, public URLs, build, and API service's separate `/api` path stay unchanged.
Production startup runs `artifacts/glyph/server/start.mjs`; deployment metadata was
updated with the validated artifact configuration tool.

**Why:** On both published hostnames, the old static HTML lacked the configured
headers even though the API sent them. Another API middleware or an HTML meta tag
would not provide HTTP framing protection for the document.

The web artifact now needs a production Node process. Startup validates the built
index and has a managed `/` startup probe; shutdown drains connections with a
bounded deadline. The service does not handle sessions, database access, Gmail,
or API authentication. These stay with the existing API service.

## Delivered policies

Every response from the production web service includes:

- `Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'`
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

HTML is `no-store`; hashed JS/CSS assets retain long-lived immutable caching.
Downloads are not replaced by the SPA shell. Missing assets, source maps, hidden
files, encoded traversal attempts, and API requests are not served as SPA HTML.
Errors do not disclose filesystem paths. Unsupported methods are rejected.

## Development and local Preview

The Vite development and preview servers must also send
`X-Content-Type-Options: nosniff`, including plugin-served assets. Replit's
development-banner middleware can end its response immediately; the shared
header middleware therefore stays ordered before that plugin. The real local
`pnpm check:smoke` follows the injected script and checks the response. This is
local delivery evidence only, not published-origin evidence.

This is the existing configured CSP, **not** a new `script-src`/`default-src`
policy or a guarantee against XSS. Fonts, rich composing, attachments, auth scripts,
and top-level OAuth navigation retain their existing behavior.

TLS termination, HSTS, and HTTP-to-HTTPS routing remain at the deployment edge.
This change does not disable certificate validation or modify managed Clerk DNS.

## Preview and API routing

- Preview continues using Vite; the production framing ban does not break Replit's
  embedded Preview.
- Application routes, sign-in/sign-up callback paths, and deep links receive the
  built index.
- `/api`, including the Clerk proxy, Gmail OAuth callback, and public tracking,
  still routes to the separate API artifact. The web server deliberately returns
  404 if it receives one of those paths, rather than hiding a gateway error.
- Same-origin extension connection and the extension download URL remain unchanged.
- Owner isolation, sessions, tracking tokens, recipient rules, and databases were
  not changed.

## Regression protection

- `scripts/web-serving.contract.test.mjs` issues actual GET/HEAD requests to the
  production app with both public Host values. It checks policies on every private/
  public document path, sign-in callbacks, caching, download integrity, base paths,
  rejected files/methods, and production configuration.
- `scripts/test-document-security.mjs` deliberately removes each policy and proves
  a headerless production response cannot pass.
- `scripts/check-web-server.mjs` starts the actual production application against
  the real built output. The artifact build fails if document policies, routes,
  JS/CSS dependencies, or the extension archive fail.
- Gate negative controls demonstrate that failure of that HTTP gate prevents a
  successful frontend build. Required-runner inventory protects contract discovery.
- HTTPS smoke now requires actual document security headers on every page. It does
  not accept source configuration, API headers, or HTML meta tags as substitutes.
- The 50/100/150/200 test-body limits remain enforced.

## Release verification

**Workspace implementation is not a production fix until published and externally
verified.** Before this remediation was published, HTTPS smoke correctly failed
the old release's document-header requirement. Do not weaken the gate to accept
an older or regressed release.

After the user publishes:

1. Run `pnpm check:published https://glyph.rocks https://glyph-mail.replit.app`.
   This checks both even after a failure, requires HTTPS, checks GET and HEAD
   policies on every document, and verifies at least one year of edge HSTS.
2. Retain the per-origin timestamped outcomes. Neither a working API nor successful
   build/publishing metadata is a substitute for the external document checks.
3. Verify direct sign-in and Google callback, an authenticated page, extension
   connection/download, and normal navigation in a controlled browser. Recipient
   tracking must remain public; use invalid/synthetic tokens unless live mail
   testing is specifically authorized.

Do not describe the published header gap as closed until these live responses
have been checked.

For scheduled monitoring, configure the repository variables `GLYPH_SMOKE_ORIGIN`
and `GLYPH_SMOKE_ADDITIONAL_ORIGINS`; see the testing canon. The workflow fails
closed if the alias is omitted. The agent cannot click Publish or enable a remote
repository workflow from the checked-in configuration alone.

## Initial workspace verification

Lint, independent formatting verification, strict TypeScript, 206 unit tests,
76 contracts, 74 UI tests, and 13 gate controls passed (369 cases). Web and API
production builds passed, including the new HTTP document gate. The actual
production entrypoint also passed startup, headers, built assets/downloads, a
combined read-only smoke against the existing local API, and clean SIGTERM exit.
The dependency audit reported no vulnerabilities.

The initial pre-publish live smoke failed with `missing CSP frame-ancestors 'none'`.
That was an unresolved deployment observation, not a passing live result.

## Follow-up gates and external evidence

On 2026-11-08, the expanded verification passed 217 unit cases, 76 contracts,
74 UI cases, and 13 gate controls (380 total), plus lint, independent Prettier
verification, TypeScript, and both production artifact builds. These include a
real CLI child-process negative control proving that two headerless origins
both get checked and produce a nonzero exit. No production data was changed.

At 2026-11-08T20:28:16Z–20:28:18Z, the multi-origin live probe checked both
`https://glyph.rocks` and `https://glyph-mail.replit.app`. Both passed readiness
but failed the root HTML CSP requirement. Separate `/emails` GET and HEAD probes
also returned 200 on both origins with HSTS present, but CSP, X-Frame-Options,
nosniff, Referrer-Policy and Permissions-Policy absent; caching was `private`,
not the required `no-store`.

At that observation time, header release acceptance was blocked on publishing
and external reverification. No publish was triggered by the agent. The scheduled
workflow was updated in source; remote repository configuration and workflow
activation were not performed or established.

## Successful post-publish verification

The user confirmed republishing succeeded. Publishing metadata reports a
successful build completed at 2026-11-08T21:14:25Z. The previous failing probe
at 21:10:51Z–21:10:53Z preceded that publication; it was not evidence of failure
of the newly published serving configuration.

At 2026-11-08T21:30:24Z–21:30:35Z, this command exited successfully:

```sh
pnpm check:published https://glyph.rocks https://glyph-mail.replit.app
```

Both origins independently passed:

- GET and HEAD document policies across all 11 smoke document routes (44
  document responses across both hosts), including CSP, frame denial, nosniff,
  referrer and permissions policies, and no-store caching.
- HTTPS certificate validation and at least one year of edge HSTS.
- Bounded database readiness, entry and lazy asset graph, and extension ZIP.
- Anonymous account reads returning 401.
- Invalid-token pixel delivery returning a GIF and invalid link returning 404,
  without generating customer engagement or sending mail.

**The production HTML security-header delivery gap is resolved at this observed
release.** `glyph.rocks` remains canonical; the alias is compatibility coverage.
This point-in-time success is not continuous-monitoring evidence, comprehensive
XSS protection, authenticated browser/OAuth acceptance, or real Gmail delivery
evidence. Those remain separate checks. No additional publish was triggered by
the agent.

## CSP compatibility and HTTP edge follow-up

On 2026-12-05, Chromium loaded the published sign-in document and observed the
report-only candidate flagging Replit-injected `replit-cdn.com` feedback and
`i.replit.com` telemetry scripts, plus the telemetry `i.replit.com/api/send`
connection. The candidate CSP now includes these exact platform origins. The
enforced CSP remains unchanged. This is a deliberate compatibility exception:
the two scripts already run in the published document, and this allowlist
preserves them; their trust implications still belong in the policy review.
Do not promote the candidate to enforcement until sign-in and OAuth have been
checked in a real signed-in browser after publication. No report collector is
configured.

On 2026-12-05, the canonical `http://glyph.rocks/` returned a 301 to
its HTTPS origin. The alias's internal DNS route initially refused port 80.
Using the public DNS result with `curl --resolve`, retaining the hostname,
confirmed a 301 from `http://glyph-mail.replit.app/` to
`https://glyph-mail.replit.app:443/`. Both public HTTP origins therefore had
verified HTTPS upgrade redirects at that observation. Do not interpret an
internal DNS route failure as a public edge failure.

A separate local Chromium document using the adjusted candidate policy loaded
both platform scripts and rendered without CSP violations. This checks those
script-loading exceptions, not all application features or signed-in flows.

The published unauthenticated MCP authorization request also returned a
same-origin sign-in redirect with its authorization path preserved. A local,
database-backed integration test confirms the server rejects an untrusted
OAuth callback after authentication; existing tests cover valid PKCE exchange.
Neither test simulates an actual user's Clerk/Google login. The multi-origin
HTTPS smoke passed on both hosts on 2026-12-05; this CSP policy adjustment
remains workspace-only until the user publishes and repeats browser checks.
