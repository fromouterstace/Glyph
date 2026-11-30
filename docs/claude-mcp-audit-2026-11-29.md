# Internal Claude MCP audit — November 29, 2026

This records the local implementation and checks through November 30 UTC
(November 29 Pacific). It is not proof that the published app has this code.
The maintained behavior contract is [Claude MCP](claude-mcp.md).

## Required rule: no deletion

The user explicitly stated that the MCP server should not delete anything.
This is now recorded in the product canon and the MCP contract.

- The 11 exposed tools read only. They cannot delete or change business records,
  remove Library files, send mail, enroll recipients, or forward destructive
  requests to MCP-Rib.
- `DELETE /api/mcp` is explicitly rejected with 405 after bearer authentication.
  It never enters a tool or data service. The prior stateless SDK path did not
  implement business deletion; the explicit rejection makes this boundary clear.
- OAuth necessarily inserts client/code/grant records and updates code use,
  token rotation, and revocation state. Revocation retains the grant row.
  It does not delete records, attachments, or App Storage objects.
- Removing expired in-memory rate-limit entries and clearing a temporary browser
  consent cookie are not deletion of Glyph records or files.
- Source-pattern checks provide a regression tripwire, not a universal proof
  against every possible indirect destructive call. Keep reviewing service
  dependencies and the exact tool allowlist when adding capabilities.

## Access and protocol review

- The server is hosted by Glyph, independent of external MCP-Rib.
- Streamable HTTP initialization and discovery, S256 PKCE, explicit account-bound
  consent, code reuse/replay rejection, token rotation, and revocation were tested.
- Access/refresh tokens and authorization codes are stored only as hashes.
  Request logging excludes query strings and headers.
- Tools use the existing shared business-record permissions; Opportunities
  remain owner-private. Tool arguments cannot choose another user's identity.
- Shared sequence output contains generic copy, not enrollment identities or
  recipient-specific resolved snapshots. Ordinary email attachments and private
  mailbox content are not exposed as Library documents.
- Dependency failures return a generic tool error instead of provider/database
  exception details. Tools advertise read-only, non-destructive annotations.
- MCP is explicitly unavailable with 503 when required configuration is absent;
  missing MCP configuration does not prevent the rest of Glyph from starting.

## Fixes found during verification

- Simplified new functions to meet the enforced complexity limit.
- Kept the private-route discovery gate strict: replaced the catch-all HTTP
  route with explicit methods rather than allowing arbitrary route methods.
- Corrected OAuth metadata to advertise only the supported public-client
  authentication method, including revocation.
- Fixed the signed-in sign-in-page return and Clerk router callbacks so
  `/authorize` is loaded by the server rather than redirected to Gmail or
  treated as an unmatched client-side page.
- Added the new suites to the required-runner/discovery inventory.

## Evidence recorded

- Full workspace TypeScript checking passed.
- Lint and formatting passed after the final no-deletion change.
- Offline schema review, documentation, source reachability, test discovery,
  extension packaging, selected-source coverage, and gate negative controls passed.
- The wider database integration chain passed, including service and
  process/restart contracts. The final focused MCP suite passed eight tests;
  four MCP security contracts passed.
- A fresh compiled production-style runtime passed the HTTP and smoke gates
  before the final change to explicitly reject DELETE. That final narrow change
  was covered by the focused MCP integration suite and record snapshots.
- A real development browser journey passed registration, signed-in consent,
  token exchange, initialization, tool discovery, and revocation.
  A focused follow-up confirmed the signed-in authorization return fix.
- The no-deletion test compares fixture Contacts, CRM decisions, Sequences,
  enrollments, attachments, and messages before/after DELETE and invented
  destructive-tool attempts. It also confirms revocation retains the grant row.

## Database and release state

The user explicitly approved applying the additive MCP schema to development:
three tables and four indexes. The exact reviewed plan was applied
transactionally to development only, with bounded lock/statement timeouts;
development readiness returned 200. No existing business records were altered.
Production schema application and publishing were not performed.

## Remaining checks and limitations

1. Review Publish's actual database diff; publish through the supported path.
2. Verify the published metadata, MCP endpoint, and readiness on the canonical
   origin, then complete an actual connection from Claude.
3. A complete signed-out sign-in using Clerk's fields was not browser-tested.
   Its redirect configuration was unit-tested; the signed-in return was
   browser-tested.
4. The 60-request/minute budget is per process, not a distributed quota.
5. OAuth revocation works, but Glyph has no separate connected-client management
   page. A client can revoke through the OAuth endpoint.
6. Library content reads currently support text formats up to 32 KiB, not binary
   document extraction. This is intentional, not full Library format support.
7. Older Preview logs contained invalid-hook-call errors on a lazy signed-in
   page before the frontend restart. The later consent checks and fresh sign-in
   screenshot did not reproduce them; that is not verification of every
   signed-in page, including Availability.
