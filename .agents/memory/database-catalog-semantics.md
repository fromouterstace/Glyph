---
name: Database catalog semantics
description: Why database readiness must allow equivalent generated constraint names.
---

Check delivery uniqueness and foreign references by key columns, referenced
table/columns and delete action rather than assuming generated names match.

**Why:** Reviewed additive SQL used PostgreSQL-default constraint names while
Drizzle-generated isolated fixtures used different names for equivalent
constraints. Name-only checks can falsely reject a healthy deployment and can
miss a same-named constraint protecting the wrong columns.

**How to apply:** When extending database readiness or comparing schema catalogs,
verify semantics in both the reviewed-SQL and generated-fixture environments.
Keep broken-definition negative controls, not only missing-name tests.

Do not treat a successful Drizzle process exit as proof that development schema
application completed.

**Why:** Drizzle reported a composite-foreign-key dependency-ordering error and
an interactive-prompt failure while returning exit code zero. A table was created
before its referenced uniqueness key, leaving a partially applied expansion.

**How to apply:** Review tool output and verify actual catalog/readiness
semantics after schema application. Never select truncation to resolve an
additive uniqueness change. Production application remains owned by Publish;
never introduce startup DDL or custom production migration scripts.
