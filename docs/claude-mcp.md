# Claude remote MCP access

Glyph's built-in MCP server is separate from the external MCP-Rib connection.
It uses stateless Streamable HTTP at the published endpoint:

- Production MCP endpoint: `https://glyph.rocks/api/mcp`
- Protected-resource metadata:
  `https://glyph.rocks/.well-known/oauth-protected-resource/api/mcp`
- OAuth authorization-server metadata:
  `https://glyph.rocks/.well-known/oauth-authorization-server`

Claude discovers OAuth and performs Dynamic Client Registration at
`/register`. Authorization, token exchange, refresh and revocation use
`/authorize`, `/token` and `/revoke` on the published origin. Only Claude's
hosted callback and Claude Code loopback callbacks are accepted. OAuth uses
authorization-code flow with S256 PKCE; Glyph never asks Claude users for a
shared API key or accepts bearer tokens in URLs.

## Connect

1. Publish the app with the reviewed MCP database schema. The approved tables
   have been applied to development only; Production is not ready for Claude
   until Publish applies them and readiness passes.
2. In Claude, add a custom remote connector using
   `https://glyph.rocks/api/mcp` and choose OAuth when prompted.
3. Sign in to the intended Glyph account, review the requested permissions,
   and approve them. Each Claude client receives a separate account-bound
   grant. New requests without an OAuth scope default to both `glyph:read` and
   `glyph:activity:read`; the consent screen describes the owner-private
   activity data before approval.

Clients explicitly requesting only `glyph:read` remain read-only and do not
receive activity tools. Existing `glyph:read` grants do not gain activity access
on refresh; reconnect the client and approve the additional scope to enable it.

Individual lead sequence intake uses another explicitly consented scope,
`glyph:sequence:draft`. Existing read/activity grants cannot acquire it through
refresh. Request `glyph:read glyph:sequence:draft` (plus `glyph:activity:read`
only if activity reads are needed), reconnect, and approve the consent
describing private draft intake and review alerts. See
[Individual lead sequences](individual-sequences.md) for payloads and limits.

The development Preview is not the production connector endpoint. OAuth tokens
are bound to the Glyph account that approved the request; signing in to Preview
does not authorize a Production account.

## Available tools and limits

The base and activity tools are read-only:

- Shared Leads: `search_leads`, `get_lead`
- Shared Contacts: `search_contacts`, `get_contact`
- Shared Companies: `search_companies`, `get_company`
- Shared Sequences: `list_sequences`, `get_sequence_copy`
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
tool calls over POST. The server also enforces a per-process limit of 60
requests per account per minute. The in-memory rate limit is per server process,
not a global cross-replica quota.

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

The MCP server cannot send outreach email, enroll recipients, change CRM records, book
meetings, connect to Gmail, read private mailbox content or credentials, or
forward tool calls to MCP-Rib. Shared sequence tools return generic template
copy only: enrollment identity, per-recipient rendered copy, message links and
provider diagnostics stay private. Opportunities, email activity and bookings
remain limited to the owning Glyph account.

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
revocation flow when a connector is removed. No separate Glyph connection
management page is included.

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
