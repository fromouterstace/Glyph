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

Transaction-local PostgreSQL settings survive a successfully released savepoint.
Restore the previous owner setting on successful nested work; let rollback undo
settings on failure, without masking the original database error.

**Why:** An isolated FORCE RLS test found owner context still visible outside a
completed savepoint even though SET LOCAL was used.

**How to apply:** Test the real owner-context helper with nested transactions,
failed work and sequential different owners before expanding isolation coverage.
