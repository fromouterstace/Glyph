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

Publish prerequisite composite unique indexes separately before introducing
dependent foreign keys when those indexes do not already exist in production.

**Why:** The generated Publish diff has previously placed a dependent foreign
key before its unique target key. A reviewed SQL plan's ordering does not
control the platform-generated diff.

**How to apply:** Verify prerequisite key semantics in production after the
first Publish; only then include dependent FKs in development for the next
Publish. Do not claim key-only preparation enforces relationship consistency.

Pair catalog-drift rejection tests with a real PostgreSQL healthy-schema check
and recovery after restoration. Mocked SQL inspection alone is not sufficient.

**Why:** A catalog query with a syntax or catalog-column error can make every
negative readiness test return `not_ready`, falsely appearing to detect drift.
Only a healthy-schema success distinguishes semantic rejection from a broken
verifier.

**How to apply:** Exercise the generated query against an isolated current
schema, require readiness before each mutation batch, and require recovery after
restoring definitions. Keep SQL-string tests for policy coverage, not execution
correctness.
