# Transport and authentication audit — 2026-11-14

## Scope and evidence

Production observations were recorded on 2026-11-14 around 18:56 UTC against
`https://glyph.rocks` and `https://glyph-mail.replit.app`. These are a dated
snapshot, not proof of the absence of vulnerabilities or a guarantee of future
availability. Production data and schema were not modified; no real email or
booking was created.

- TLS certificate verification succeeded for both HTTPS origins.
- Canonical HTTP redirected to HTTPS. The alias refused an HTTP connection;
  an alias HTTP redirect was not verified.
- Published smoke passed for both origins: app documents and HEAD policies,
  entry/lazy assets, extension ZIP, denied private API access, invalid bearer
  tokens, forged owner headers, sensitive-file paths and invalid tracking tokens.
- Every response read by the strengthened smoke requires `nosniff`; public HTTPS
  responses additionally require at least one year of HSTS.
- `/.env`, `/.git/config` and `/package.json` returned 404 for GET and HEAD.
- Dependency audit, static security analysis and sensitive-data analysis reported
  no findings. Recognizable-secret scans passed for resources fetched by smoke.
  These checks do not rule out unknown vulnerabilities or every credential format.

## Finding patched in workspace

The native Gmail router incorrectly described itself as inheriting authentication
and same-origin checks from a sibling router. Its handlers checked identity, but
native writes lacked their own cross-site request boundary. Router-local
middleware now requires a validated user and session, sets private/no-store
caching and rejects non-same-origin requests before mailbox access.

A database-backed negative test confirms that a cross-site sync is rejected
before contacting Google. Authentication HTTP contracts also assert anonymous
settings access is denied with no-sniff and private caching headers.
The patch must be published and verified live before claiming production closure.

## Intentionally public routes

Landing/sign-in/sign-up pages, the static SPA shell and assets, auth bootstrap,
minimal health/readiness APIs, opaque tracking URLs and bearer-token booking
pages are public by design. App screens use client-side sign-in protection, but
that is not the private-data boundary: backend authentication and owner-scoped
queries protect account data. A booking or tracking token is not proof of a
particular recipient's identity.

No-sniff is an HTTP MIME interpretation defense, not packet encryption. HTTPS
provides transport encryption to the public edge; application services sit behind
that TLS-terminating edge.

## Remaining limits

- Read-only production catalog inspection found **17 Glyph tables and zero with
  row-level security enabled or forced**. Tenant isolation still relies on
  application ownership checks and relationship constraints.
- The expected restricted role was absent and the production runtime-connection
  secret was not configured. Production least privilege and the two-person
  deletion restriction are not established by checked-in policies or test fixtures.
- Production restore recovery and remote branch enforcement were not verified.
- The deployed CSP protects framing, objects and base URLs; it is not a complete
  script-source/XSS policy. Do not tighten it without validating Clerk, OAuth and
  embedded Preview compatibility.
- Public `/healthz` is not routed by the deployment edge. Internal web liveness
  remains checked in the fresh-build runtime gate; public smoke checks routed
  API readiness and real document/asset responses instead.
- Controlled browser sign-in, OAuth consent, real Gmail delivery and Google
  event invitations were not exercised by these anonymous security probes.

## Reproduction

- `pnpm check`
- `pnpm check:http`
- `pnpm check:runtime`
- `pnpm check:published -- https://glyph.rocks https://glyph-mail.replit.app`

Use the [safeguard status map](safety-status.md) and
[testing canon](testing-canon.md) for current authority and evidence boundaries.
