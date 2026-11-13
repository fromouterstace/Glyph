---
name: Proxy timeout ownership
description: Why proxy deadlines must clean up per request rather than accumulating socket listeners.
---

Keep request deadlines request-owned and release them on response completion
or connection closure. Do not increase listener limits to conceal warnings.

**Why:** Inspection of the installed proxy transport revealed that its incoming
socket timeout option registered an anonymous callback for every request on a
reused socket, without removing previous callbacks. An outgoing-request timeout
does not have the same ownership problem. A real keep-alive exercise was needed
to establish this; adapter mocks alone would not expose accumulation.

**How to apply:** When changing proxy dependencies or timeout configuration,
inspect the actual transport implementation and exercise repeated requests on
one real socket, preserving upstream error status/body behavior. Maintain the
distinction between absolute request deadlines and idle timeouts. Other warning
sources remain possible: use bounded, sanitized stack-location diagnostics
rather than attributing every production warning to this one path.
