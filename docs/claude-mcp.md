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

1. Publish the app with the reviewed MCP database schema. The project is not
   ready for Claude until the production tables are present and readiness passes.
2. In Claude, add a custom remote connector using
   `https://glyph.rocks/api/mcp` and choose OAuth when prompted.
3. Sign in to the intended Glyph account, review the read-only permission, and
   approve it. Each Claude client receives a separate account-bound grant.

The development Preview is not the production connector endpoint. OAuth tokens
are bound to the Glyph account that approved the request; signing in to Preview
does not authorize a Production account.

## Available tools and limits

The initial tool set is read-only:

- Shared Leads: `search_leads`, `get_lead`
- Shared Contacts: `search_contacts`, `get_contact`
- Shared Companies: `search_companies`, `get_company`
- Shared Sequences: `list_sequences`, `get_sequence_copy`
- Shared Library: `search_library_documents`, `read_library_document`
- Owner-private Opportunities: `search_my_opportunities`

List tools return at most 50 records per page. Library file reads are limited to
plain text formats up to 32 KiB. MCP requests have a 512 KiB body ceiling, a
15-second response deadline and a per-process limit of 60 requests per account
per minute. The in-memory rate limit is per server process, not a global
cross-replica quota.

The server cannot send email, enroll recipients, change CRM records, book
meetings, connect to Gmail, read private mailbox content or credentials, or
forward tool calls to MCP-Rib. Shared sequence tools return generic template
copy only: enrollment identity, per-recipient rendered copy, message links and
provider diagnostics stay private. Opportunities remain visible only to their
owning Glyph account.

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

Local protocol and database-fixture tests do not prove the published OAuth
callback, a Claude account connection, production schema readiness, or
cross-replica rate limiting. Verify those separately after publication.
