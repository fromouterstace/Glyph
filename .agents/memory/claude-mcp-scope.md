---
name: Glyph-owned Claude MCP scope
description: Why Glyph's Claude connection must remain separate from the external MCP-Rib integration.
---

The user asked for an internal, Glyph-hosted MCP server for connecting Claude,
and corrected the earlier interpretation: “mcrib is external.”

**Why:** The requested Claude connection is to Glyph itself, not to a third-party
MCP service. An external connector check does not satisfy that requirement.

**How to apply:** Keep Glyph's Claude authorization, permissions, and tools
independent of MCP-Rib. Do not replace the Glyph-hosted server with external MCP
forwarding when extending this connection.

The MCP server must not delete anything: no deletion of Glyph records or files.

**Why:** The user explicitly stated “the mcp server should not delete anything.”

**How to apply:** Keep destructive tools and data/file deletion out of the MCP
server. Revoking access must invalidate the grant while retaining its database
record, not remove business data or files.

Every new MCP authorization must include both `glyph:read` and
`glyph:activity:read`, even when the client requests only the base read scope.
List both names and the owner-private activity limits on the consent screen.
Existing grants remain unchanged until renewed consent.

**Why:** The user explicitly asked that Frevana always see the two read scopes
and email/meeting activity tools, while retaining explicit consent and not
silently changing previously issued read-only grants.

**How to apply:** Normalize new authorization requests to include activity,
register the tools only for tokens containing that scope, and require clients
with old grants to reconnect and approve it. Keep activity limited to the
authenticated owner's event metadata and confirmed meetings.
