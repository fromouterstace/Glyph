---
name: Schema must reach development before Publish
description: A reviewed schema change that never reaches the development database is silently absent in production and can break unrelated writes.
---

Publish copies the development database's structure to production. Writing a
reviewed schema version and passing isolated tests does not put a table anywhere.

**Why:** An optional notification outbox was never applied to development. Once
published, its insert shared a transaction with engagement recording, so every
open, click and reply was discarded for days while public requests still
succeeded.

**How to apply:** After a schema change, confirm the object exists in the
development public schema and check `/api/readyz` before and after Publish.
Keep optional side-effect inserts in a savepoint so they cannot roll back the
primary record.
