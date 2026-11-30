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

Email activity and confirmed meeting reads use the separate
`glyph:activity:read` OAuth scope. Existing `glyph:read` grants must not acquire
these owner-private records without renewed consent.

**Why:** Adding private activity metadata to an existing read grant would
silently expand what previously authorized MCP clients can access.

**How to apply:** Keep activity tools absent unless the authenticated token
includes the activity scope; describe the data limits on the consent screen.
