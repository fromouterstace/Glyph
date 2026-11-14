---
name: Database isolation rollout
description: Why RLS activation requires owner-context preparation and production administration beyond Publish.
---

Stage database isolation rather than enabling RLS blindly on the current app.
Prepare trusted owner context for requests and narrow capability access for
public tracking, booking, OAuth and background jobs first.

**Why:** Default-deny policies would break legitimate flows without that context.
Official Replit documentation confirms Publish copies supported policies but not
their dependent roles/functions or FORCE RLS; policy migration alone cannot
establish the production boundary.

**How to apply:** Keep structural preflight and real cross-owner tests distinct
from production activation. Require authorized non-owner runtime provisioning
and independent production evidence, without startup or deployment DDL.
