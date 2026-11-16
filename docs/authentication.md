# Authentication and authorization contract

## Separate identity from mailbox permission

Clerk signs the user into Glyph. Personal Google OAuth separately authorizes
Gmail, Calendar free/busy and optional event creation; see
[Gmail authorization](gmail-per-user-oauth.md) and
[Calendar availability](calendar-availability.md). Signing in with Google does
not itself authorize reading mail or creating events. Sign-in copy must identify
Glyph and must not imply that connecting a mailbox is required to authenticate.

Development and Production have isolated Clerk identities, sessions, database
records and mailbox grants. Matching email addresses do not make them the same
account. Never copy production grants or remap ownership to make Preview look
like the published app.

## Routing and embedded previews

- `/` remains a public landing page; signed-in users enter the app.
- Use in-app `/sign-in/*?` and `/sign-up/*?` routes, full base-prefixed paths
  on Clerk forms, and redirect-based OAuth. After authentication, go to `/gmail`.
- Preserve the managed Clerk host-resolved publishable key and unconditional
  proxy configuration. The proxy is production-only by environment configuration,
  not by hand-added frontend environment branches.
- Development keys and the development-mode notice are expected in Preview.
  Do not replace managed keys, modify DNS or use hosted accounts-domain popups
  to work around a sign-in error.
- When embedded, render a user-activated **Open sign-in in a new tab** or sign-up
  link instead of starting Clerk OAuth inside the frame. Use the current origin,
  artifact base path and selected form path, `target="_blank"` and
  `rel="noopener noreferrer"`. Do not copy query parameters, hashes, OAuth state
  or callback codes into the handoff link. Do not auto-open windows or disable
  Google security protections.
- A frame handoff is not a completed login and does not authenticate the original
  preview automatically. Preserve separate-tab and original-preview sessions as
  provided by the browser and Clerk; never transfer tokens in messages or URLs.

## Server authorization remains mandatory

### External requests and Bearer tokens

The installed Clerk middleware accepts Glyph Clerk session JWTs in an
`Authorization: Bearer ...` header; cookie transport is not mandatory for
private reads. The token must validate against the correct Glyph Clerk
environment. Tokens issued by another application, Google access tokens and
publishable keys are not interchangeable with a Glyph session credential.
Ownership and admin checks still apply. This is verified from application and
installed SDK source, not a completed live external request with a real token.

Bearer acceptance is not a complete third-party authorization integration.
Glyph does not define an external-client consent, scoped delegation or session
credential renewal contract here. Do not copy browser cookies or distribute
server keys to supply one. Writes retain trusted-origin and applicable mailbox
checks; non-browser clients can forge Origin, so that header is a browser-CSRF
defense, not independent service identity or permission. Do not spoof it to
present writes as a supported integration.

For external services that need only sales metadata, use the separate
[scoped read-only credential contract](external-read-access.md), not session
forwarding. Those credentials are accepted only by its explicit external
gateway, cannot authenticate as Clerk sessions, and do not support writes.

### Router and data boundaries

Mailbox-owned attachments, native Gmail, Contacts and Companies must stay nested
inside the main mailbox router after its account/origin/mailbox guard. A prior
sibling's middleware can happen to run first, but mount order is not an inherited
security contract. Independent Library, Calendar, Gmail-consent and system
routers keep their own applicable guards.

The Gmail OAuth callback accepts `GET` for the state-bound Google return, but
authenticated `HEAD` must return 405 with `Allow: GET` before state lookup/claim
or code exchange. Express's implicit GET-to-HEAD dispatch is not safe for this
one-time callback. A rejected HEAD must leave the same state usable by GET.

Protect every account-data API independently of page visibility and sibling
routers. Derive ownership from a validated session, never caller-supplied owner,
role or test headers. Require trusted same-origin requests for browser mutations.
Library authentication must not require a Gmail connection.

Private UI includes `/app`, `/email`, `/emails`, `/contacts`, contact details,
`/companies`, company details, `/library`, `/activity`, `/availability`, `/gmail`,
`/settings` and `/settings/admin`. `/system` is a compatibility redirect to the
admin page, not a separate authorization mechanism. A publicly served SPA shell
is not permission to access account data.

Admin authorization is an additional server check, not a side effect of sign-in.
The existing-account cohort uses the fixed configured cutoff, never startup
time; future signups do not inherit the grant. See the
[product canon](glyph-canon.md) for the verified-email and explicit-allowlist rules.

Public exceptions are deliberate: static landing/assets, auth bootstrap and
callbacks, narrow health/readiness responses, opaque tracking tokens and
recipient booking offers. Public does not mean unrestricted: booking reads must
have no booking side effects; explicit confirmation revalidates the offer and
availability. See [Calendar](calendar-availability.md).

Preview's developer-file server is outside Clerk's page/API guards. Its
filesystem allowlist must stay limited to browser code and dependencies:
workspace documents, backend/database source, configuration and uploads are not
public frontend assets. `fs.strict` with the automatic workspace root is not a
sufficient boundary. Private upload files must not be imported into public code.

Automatic OPTIONS at mailbox endpoints may advertise allowed methods without
account data. This narrow protocol behavior is not authenticated identity or
permission to read/write a resource, and must not grow into permissive CORS or
an account-data response. Independently guarded routers may reject OPTIONS.

## Diagnose the boundary before changing it

Identify Preview versus Production and Clerk sign-in versus Gmail/Calendar
consent. A generic Google 403 alone does not establish an OAuth test-user
restriction or identify which client failed. A successful fresh Google sign-in
page does not prove the affected account can finish authentication.

Record only sanitized hostnames, paths, HTTP outcomes and visible error codes.
Never request or log full authentication URLs, cookies, OAuth state, tokens or
authorization codes. Check managed provider configuration in the correct
environment; a code publish or passing unit test cannot grant Google access.
Do not bypass authentication or weaken origin/CSP checks to make a test pass.

## Verification boundaries

[Auth-form tests](../artifacts/glyph/tests/auth-form.test.tsx) cover embedded
handoff, no query/hash forwarding, opener isolation, both form modes and base
paths. [Sign-in-wall tests](../artifacts/glyph/tests/auth-gate.test.tsx) cover
protected UI; API denial and owner-isolation suites remain independently
required. Keep these in mandatory test discovery.

A mocked/programmatic Clerk login tests app behavior, not Google's actual
redirect or consent. Anonymous HTTP smoke, rendered sign-in screens and Google
identifier-page success are not evidence of completed login. A controlled live
check must separately verify callback completion, session persistence, private
API access and sign-out denial without recording credentials.
