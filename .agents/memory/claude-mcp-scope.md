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

Every new MCP authorization must include `glyph:read`,
`glyph:activity:read`, `glyph:sequence:draft`, and
`glyph:sequence:enrollments:read`, even when the client requests only the base
read scope. The enrollee scope exposes names, email addresses and enrollment
statuses for shared sequences, but not personalized copy or sender details.
List all names and their data/action limits on consent. Existing grants remain
unchanged until renewed consent.

**Why:** The user asked Frevana to see activity, draft tools, and who is
enrolled in each sequence, while retaining explicit consent and not silently
changing previously issued grants.

**How to apply:** Normalize new authorization requests to include activity,
draft intake and enrollee reads; register scoped tools only for tokens
containing their permission, and require old grants to reconnect and approve
them. Keep activity owner-private; enrollee reads limited to shared identity and
status; draft tools may stage only and must not approve, enroll, send, or delete.

Company research defaults only for Frevana's exact dynamic-registration
profile: client name `Frevana MCP Client` and sole redirect
`http://localhost:10222/callback`. Other clients must request it separately.
This profile uses self-asserted OAuth metadata, so owner consent remains
mandatory and must clearly show the research permission.

**Why:** The user explicitly asked for Frevana's default consent to include
research, while keeping that access out of other clients' defaults. Research
grants let an external worker configure discovery and save durable findings.

**How to apply:** Add research only for the exact Frevana name-and-callback
profile during new authorization. Keep other clients at the four established
defaults, require owner approval, and preserve exact existing permissions when
refreshing tokens.

Keep MCP connection/discovery budgets separate from tool-execution budgets.

**Why:** A burst of legitimate Claude requests exhausted the shared account
quota and Claude displayed “Server not responding” even though OAuth and the
server remained healthy. Reconnecting cannot repair an exhausted account quota.

**How to apply:** Preserve bounded, account-wide quotas across grants, reserve
connection capacity independently, and return retry guidance on throttling.
Never treat a connector's generic error label alone as proof of an outage.
