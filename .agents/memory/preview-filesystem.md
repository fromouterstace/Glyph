---
name: Preview filesystem boundary
description: Why strict Vite filesystem mode alone is unsafe for this workspace's internal documents.
---

Treat Preview's developer-file delivery separately from account authentication
and production static serving.

**Why:** In this pnpm workspace, Vite's automatic workspace-root allowance served
an internal documentation file without a Clerk session even with strict mode
enabled. Production's static allowlist did not reproduce that exposure.

**How to apply:** Do not restore whole-workspace filesystem access to fix an
import. Keep the browser dependency boundary narrow, place deliberately public
assets separately from uploads, and verify deny behavior with synthetic HTTP
fixtures. Do not infer anonymous internet reachability from an app-layer probe
without checking Preview's separate platform access policy.
