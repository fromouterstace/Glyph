---
name: HTTP contract runner auth
description: Clerk configuration required when running API HTTP checks outside the configured Replit services
---

Running the API server with both Clerk keys absent can start the process but returns HTTP 500 for unauthenticated HTTP contract requests, even on health-check requests that pass through Clerk middleware.

**Why:** A bare GitHub-style API server does not reproduce the configured Replit auth environment, and the resulting 500s are not meaningful evidence about the route contracts.

**How to apply:** Run HTTP contracts against the configured Replit API or provide valid Clerk test configuration through the appropriate secrets workflow. Do not disable Clerk middleware, add a test identity header, or weaken auth to make the HTTP suite pass.

Validation workflows cannot assume that managed Preview services are running.

**Why:** An independently launched HTTP validation targeted the shared proxy
without owning its API startup. Its health preflight received 502s and cancelled
the entire suite before any contract assertion ran. This was a missing test
target, not evidence that hundreds of route contracts had regressed.

**How to apply:** Keep default validation self-contained, with an owned
ephemeral API and isolated schema. Reserve running-app targets for explicit live
checks. Preserve real Clerk authentication and fail clearly when required test
configuration is absent; do not compensate by weakening auth or probe assertions.
