# Claude remote MCP access

Frevana company research uses the separate `glyph:company:research` permission
and six research tools. See [company research](company-research.md) for setup,
schemas, claim recovery and the worker prompt. Existing grants do not gain this
permission on refresh; reauthorization must request it explicitly.

Glyph's built-in MCP server is separate from the external MCP-Rib connection.
It uses stateless Streamable HTTP at the published endpoint:

- Production MCP endpoint: `https://glyph.rocks/api/mcp`
- Protected-resource metadata:
  `https://glyph.rocks/.well-known/oauth-protected-resource/api/mcp`
- OAuth authorization-server metadata:
  `https://glyph.rocks/.well-known/oauth-authorization-server`

MCP clients discover OAuth and perform Dynamic Client Registration at
`/register`. Authorization, token exchange, refresh and revocation use
`/authorize`, `/token` and `/revoke` on the published origin. Redirects must
match a registered URI allowed by Glyph. OAuth uses authorization-code flow
with S256 PKCE; Glyph never asks users for a shared API key or accepts bearer
tokens in URLs.

## Connect

1. Publish the app with the reviewed MCP database schema. The approved tables
   have been applied to development only; Production is not ready for Claude
   until Publish applies them and readiness passes.
2. In Claude, add a custom remote connector using
   `https://glyph.rocks/api/mcp` and choose OAuth when prompted.
3. Sign in to the intended Glyph account, review the requested permissions,
   and approve them. Each Claude client receives a separate account-bound
   grant. Every new authorization includes `glyph:read`,
   `glyph:activity:read`, `glyph:sequence:draft`, and
   `glyph:sequence:enrollments:read`, even if the client asks only for
   `glyph:read`. The consent screen lists all scope names and describes the
   owner-private activity data, shared-sequence enrollee identities, and
   draft-staging limits before approval.

   Frevana's MCP registration additionally defaults to
   `glyph:company:research` when its registered name is exactly
   `Frevana MCP Client` and its sole redirect URI is
   `http://localhost:10222/callback`. Other clients must explicitly request
   research or use `request_company_research_reauthorization`. Client names
   and redirect URIs are self-registered OAuth metadata, not cryptographic
   proof of application identity; the owner must still review and approve the
   consent screen.

Existing grants do not gain activity, draft, or enrollee identity access on
refresh. Reconnect the client and approve the expanded consent to enable those
tools.

Individual lead sequence intake uses the `glyph:sequence:draft` scope. Only the
designated reviewer can invoke the draft tools; approval, enrollment and sending
remain unavailable through MCP. Reconnect the client and approve the consent
describing private draft intake and review alerts. See
[Individual lead sequences](individual-sequences.md) for payloads and limits.

Enrollee reads use the separate `glyph:sequence:enrollments:read` scope. The
tool returns names, email addresses and enrollment statuses for a selected
shared sequence. It does not return recipient-specific copy, sender mailbox
details, or provider diagnostics.

The development Preview is not the production connector endpoint. OAuth tokens
are bound to the Glyph account that approved the request; signing in to Preview
does not authorize a Production account.

## Available tools and limits

Base shared-record, activity, sequence-enrollee and opportunity tools are
read-only. Separately scoped MCP capabilities allow reviewer-only draft staging
and Frevana company-research job operations; they do not authorize draft
approval, sequence enrollment, email sending or Salesforce writes:

- Shared Leads: `search_leads`, `get_lead`
- Shared Contacts: `search_contacts`, `get_contact`
- Shared Companies: `search_companies`, `get_company`
- Shared Sequences: `list_sequences`, `get_sequence_copy`
- With `glyph:sequence:enrollments:read`, shared sequence enrollee identities:
  `list_sequence_enrollments`
- Shared Library: `search_library_documents`, `read_library_document`
- Owner-private Opportunities: `search_my_opportunities`
- With `glyph:activity:read`, owner-private email event metadata:
  `search_my_email_activity`
- With `glyph:activity:read`, owner-private confirmed meetings:
  `search_my_booked_meetings`

List tools return at most 50 records per page. Library file reads are limited to
plain text formats up to 32 KiB. MCP POST requests have a 512 KiB body ceiling
and a 15-second response deadline. GET requests return 405 because Glyph never
initiates server messages or offers an SSE stream; clients use request/response
tool calls over POST. The server enforces separate per-account budgets of 240
tool/other requests and 120 connection/discovery requests per minute.
Connection/discovery includes initialize, initialized notifications, ping, and
tools/list; a tool burst cannot consume this separate allowance. Both budgets
are shared across an account's grants, so reconnecting does not reset a limit.
HTTP 429 responses include `Retry-After: 60` and a JSON-RPC retry message;
clients must wait before retrying. These in-memory limits are per server
process, not global cross-replica quotas.

The activity tools read only sent-message event metadata and confirmed bookings
belonging to the authenticated Glyph account. Email activity results omit
message content, subjects, clicked URLs and credentials; opens and clicks are
marked approximate, and multi-recipient messages are not attributed to one
person. Bookings expose time, timezone and duration; guest email is returned
only when the caller supplies that exact email as a filter. Neither tool
forwards events or sends updates proactively.

With `glyph:sequence:draft`, three additional non-destructive tools may stage
private drafts: `start_individual_sequence_batch`,
`stage_individual_sequences`, and `complete_individual_sequence_batch`.
Completing a full batch queues review notifications, not outreach emails.
Approval and enrollment remain browser-only, reviewer-authorized actions.

The MCP server cannot send outreach email, enroll recipients, change CRM
records, book meetings, connect to Gmail, read private mailbox content or
credentials, or forward tool calls to MCP-Rib. Shared sequence tools return
generic template copy; the separately scoped enrollee tool returns identity
and status only. Per-recipient rendered copy, message links and provider
diagnostics stay private. Opportunities, email activity and bookings remain
limited to the owning Glyph account.

Non-Frevana clients without `glyph:company:research` can call
`request_company_research_reauthorization` to obtain an authorization URL that
preserves their current scopes and requests the optional research scope. The
client supplies its registered redirect URI, fresh OAuth state and S256 PKCE
challenge, and retains the matching verifier. The URL requires normal Glyph
sign-in and explicit owner consent; it cannot alter the current token or grant
research access by itself.

For Frevana's registered loopback callback
`http://localhost:10222/callback`, the Frevana client must have its local
callback listener running before the owner approves consent. Approval redirects
the browser to that device; the client must receive the authorization code and
exchange it with its retained PKCE verifier before its grant changes. A browser
connection-refused page means this callback and token exchange did not complete.

**No deletion:** The user explicitly requires that the MCP server never delete
Glyph records or files. No destructive tool or file-removal operation is exposed.
An authenticated `DELETE /api/mcp` returns 405 without reaching a tool or data
service; this stateless server has no MCP session to delete. OAuth revocation
updates the grant's revocation timestamp and retains its row. Expiring an
in-memory rate-limit entry or clearing a browser consent cookie does not remove
stored business records or files.

OAuth client registrations and token/code records store no raw credentials or
tokens. Access and refresh tokens are stored as SHA-256 hashes; expired or
revoked records remain as retained hashes/tombstones under the current
no-physical-deletion policy. Claude can revoke a grant through its OAuth
revocation flow when a connector is removed, and owners can revoke all active
grants for a connected MCP client from Settings → Account security without
deleting records or affecting other clients. The reauthorization tool only
creates an owner-approved OAuth link and cannot revoke or expand an existing
grant.

## Release boundary

Schema version 27 adds only the client, authorization-code and token tables plus
their reviewed indexes. It is additive; it does not change RLS, database roles,
existing data or the app's shared-record policy. Do not run DDL manually against
Production. Review and apply the development schema only through the approved
development workflow; Production schema changes go through Replit Publish.

Without a configured public origin and consent-signing secret, MCP endpoints
return an explicit 503 while the rest of Glyph remains available. In development,
the public origin defaults to the Preview origin; in Production it uses
`GLYPH_MCP_PUBLIC_ORIGIN` when set, otherwise `GLYPH_GMAIL_OAUTH_ORIGIN`.

Local protocol and database-fixture tests do not prove the published OAuth
callback, a Claude account connection, production schema readiness, or
cross-replica rate limiting. Verify those separately after publication.

See the [implementation audit and remaining checks](claude-mcp-audit-2026-11-29.md)
for the local verification handoff.
