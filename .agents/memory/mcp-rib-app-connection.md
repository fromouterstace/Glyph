---
name: MCP-Rib app connection
description: User-selected scope for Glyph connecting to their MCP-Rib server.
---

Glyph should connect to MCP-Rib only to show admin-only connection health and discover available tool names/descriptions. Do not invoke tools from Claude or call `glyph_request` as part of this scope.

**Why:** The user selected “Connect and check status” rather than giving MCP tools to Claude.

**How to apply:** Keep MCP credentials server-side, use the fixed approved endpoint, restrict status access to system administrators, and never bypass Glyph authentication or expose credentials.
