# Threat Model

## Project Overview

Glyph is a Gmail-connected sales tracking application with a React frontend,
Express API, PostgreSQL storage and Clerk sign-in. Its remote Streamable HTTP
MCP server lets authorized clients read selected Glyph data and, under
separately approved scopes, stage sequence drafts or submit company research.
External clients such as Frevana perform research; Glyph authenticates them,
queues work and stores the submitted findings.

The published app is intentionally internet-reachable so recipient mail clients,
public booking links and authorized OAuth clients can reach their required
endpoints. Internet reachability is not authorization: private account APIs
must require a validated Clerk identity and owner scope. Production deployment
privacy and network exposure are separate from these workspace controls.

## Assets

- **OAuth grants and signing material** — bearer and refresh tokens authorize
  access to account data and tool operations. Raw tokens must never be logged or
  stored; consent signatures, tokens and authorization codes require
  cryptographically secure handling and bounded lifetimes.
- **Account identity and private CRM data** — lead, contact, opportunity and
  company details are tied to the Glyph account that approved the grant.
- **Email activity and sequence information** — activity can reveal business
  relationships; enrollee identity and personalized drafts are more sensitive
  than generic sequence metadata.
- **Company research and draft submissions** — external clients may write
  findings or stage drafts only within the explicit scope and account boundary.
  Research is agent-reported and must not be presented as independently
  verified.
- **Application and database integrity** — a compromised API or authorization
  boundary could expose or change retained business records across accounts.
- **Public recipient capabilities** — opaque tracking and booking tokens grant
  narrowly scoped access to the associated recipient flow; they are not proof
  of a person's identity and must not disclose mailbox or account data.

## Trust Boundaries

- **MCP client to public OAuth endpoints** — dynamic registration,
  authorization, token exchange, refresh and revocation accept untrusted
  client input and must constrain clients, callback URLs, resources and scopes.
- **Browser consent to Glyph authorization** — a signed-in Clerk session and
  same-origin consent submission bind approval to one user and one validated
  authorization request.
- **MCP bearer token to API tools** — each request must validate the token,
  intended resource, account binding and individually granted scopes before
  exposing tools or data.
- **API to PostgreSQL** — owner-private operations must run in the authenticated
  owner context; explicitly shared reads must use only the reviewed shared-read
  path.
- **Frevana to research records** — external findings are untrusted input.
  Glyph validates their shape and claim ownership but cannot attest that the
  external research is accurate.
- **Internet client to public deployment** — untrusted clients can reach the
  public site, health/readiness, Clerk bootstrap/proxy, recipient tracking and
  booking, and MCP OAuth protocol endpoints. Private dashboard and account APIs
  must independently enforce Clerk authentication, owner scoping, and
  same-origin protections for browser writes. These product-required public
  endpoints must return only the data needed for their specific flow.
- **Glyph server to external providers** — Gmail and Calendar use Google APIs;
  Clerk proxying uses its fixed provider host; Salesforce and Slack use Replit's
  managed connectors; object storage uses the Replit sidecar and provider-signed
  storage URLs; optional Discord delivery uses a configured HTTPS webhook. These
  are required integrations, not permission for arbitrary URL fetching.
- **Browser to external providers** — sign-in and explicitly selected file
  transfers require provider traffic. Glyph no longer downloads web fonts from
  Google; browser uploads must use server-generated signed storage URLs without
  ambient credentials.
- **Development/Preview to Production** — Preview schemas and data do not
  establish production readiness. Production changes must follow the reviewed
  Publish path.

## Scan Anchors

- Production MCP setup: `artifacts/api-server/src/lib/mcp-setup.ts`
- Inbound route inventory and middleware order:
  `artifacts/api-server/src/app.ts`
- Private route authentication and same-origin guards:
  `artifacts/api-server/src/routes/glyph.ts` and its mounted child routers
- Public recipient token handlers:
  `artifacts/api-server/src/routes/glyph-tracking.ts` and
  `artifacts/api-server/src/routes/calendar-booking.ts`
- Provider egress boundaries: `artifacts/api-server/src/lib/gmail-oauth-config.ts`,
  `artifacts/api-server/src/lib/clerkProxyMiddleware.ts`,
  `artifacts/api-server/src/lib/discord-provider.ts`, and the managed
  Salesforce/Slack connector providers
- Browser response policy and local-only fonts:
  `artifacts/glyph/server/app.mjs` and `artifacts/glyph/src/index.css`
- OAuth provider, consent, scope normalization and token storage:
  `artifacts/api-server/src/lib/mcp-oauth.ts`
- MCP bearer handling and HTTP methods:
  `artifacts/api-server/src/routes/glyph-mcp.ts`
- Redirect URI policy: `artifacts/api-server/src/lib/mcp-oauth-policy.ts`
- Tool registration and research validation:
  `artifacts/api-server/src/lib/mcp-tools.ts`,
  `artifacts/api-server/src/lib/mcp-company-research-tools.ts`,
  `artifacts/api-server/src/lib/company-research-policy.ts`
- Protocol, OAuth, scope-isolation and data-boundary tests:
  `scripts/tests/mcp-server.integration.test.mjs`
- `artifacts/mockup-sandbox` is a development preview service, not part of the
  published MCP request path.

## Threat Categories

### Spoofing

An attacker could impersonate a Glyph user or MCP client to obtain business
data. OAuth clients must be public PKCE clients using S256, with callback URIs
restricted to the explicitly supported HTTPS and loopback forms. Authorization
codes and opaque tokens must be unpredictable, short-lived as appropriate, and
stored only as hashes. Every bearer token must be validated for expiry,
revocation, account binding and the exact Glyph resource before a tool runs.

### Tampering

An MCP client could submit forged, stale or cross-account changes. Every tool
must validate input server-side, derive the owner from the validated token, and
use owner-bound database operations. Write tools must require an explicit scope
and the applicable owner setting or active claim. Research completion must
reject stale claims and prevent overwriting completed findings. User-provided
research must remain labeled as agent-reported.

### Repudiation

A user or client could dispute a sensitive authorization or write. Preserve
authorization, token revocation, claim and completion state with timestamps and
stable identifiers. Operational logs must record useful outcome and failure
categories without recording bearer tokens, OAuth codes, consent cookies,
credentials or private email content.

### Information Disclosure

An overbroad tool could expose private mailbox content, another account’s data,
or information outside a client’s scope. Enforce OAuth scopes on the server,
not only in client configuration or tool descriptions. Existing grants must not
gain new permissions during refresh. Owner-private activity and queue state
must remain private; only reviewed shared records and completed shared findings
may cross the account boundary. Responses and errors must omit secrets and
unnecessary personal data.

### Denial of Service

Unauthenticated OAuth traffic or an authorized client could consume excessive
CPU, database connections or request time. Bound HTTP bodies, tool input size,
request duration and per-account request volume. Current MCP request budgets
are process-local; availability guarantees must account for deployment
replicas. The MCP SDK's dynamic-registration handler applies a default limit of
20 requests per hour per IP; verify forwarded client-IP handling in production
and consider shared limits for the other public OAuth endpoints. Express trusts
exactly four proxy hops, matching the four forwarded entries the published proxy
chain was observed to append. Re-measure before changing it or the hosting path:
too many lets callers choose their rate-limit identity, too few makes visitors
share one.

Open and click requests now also supply client addresses and user agents that
Glyph stores encrypted with expiry. These inputs are caller-controlled and must
never be treated as identity; raw values are owner- and administrator-only and
every view is logged. The API build downloads a network table from iptoasn.com.

### Elevation of Privilege

A client could request more access than the user approved, or exploit a tool
that performs a more powerful action than its scope permits. The server must
reject unsupported scopes and refresh-token scope expansion; expose optional
tools only when their corresponding scope is present; and separately enforce
reviewer, owner and claim checks on each operation. MCP must not gain a route
to send email, enroll recipients, mutate Salesforce records, or delete Glyph
records.

### Server-Side Request Forgery

Research evidence contains URLs supplied by an external client. Glyph must
validate and store those URLs without fetching them server-side. Any external
research worker that opens them has a separate SSRF boundary and must validate
destinations independently; this threat model does not establish the security
of that worker.
