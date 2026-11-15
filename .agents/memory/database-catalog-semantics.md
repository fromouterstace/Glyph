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

Publish prerequisite composite uniqueness separately before introducing
dependent foreign keys when the keys do not already exist in production.
Prefer explicit UNIQUE constraints; the referenced-index introspection
limitation below can invalidate an otherwise correctly staged index-only key.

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

Standalone unique indexes used as foreign-key targets can disappear from
Drizzle's introspected index inventory.

**Why:** The introspector joins `pg_constraint.conindid` without restricting the
constraint type, treating an index referenced by a foreign key as though a
primary/unique constraint owns it. Development with a new FK and production
without it can therefore produce a DROP of a valid production supporting index.
Converting to explicit UNIQUE constraints in the same diff is insufficient:
the generator can add foreign keys before those constraints.

**How to apply:** Compare live index OIDs and constraint types in both catalogs.
Use separately published prerequisite UNIQUE constraints before dependent FKs,
with explicit approval before deferring/removing development constraints.
Never remove supporting uniqueness or reorder production DDL outside Publish.

CASE-led CHECK expressions require a catalog-to-migration round-trip check.

**Why:** PostgreSQL can deparse them as `CHECK (\nCASE ... END)`, while the
introspector strips only a double-parenthesized CHECK wrapper. A generated diff
can then contain invalid `CHECK (CHECK (...))` despite a valid source constraint.

**How to apply:** Prefer an equivalent explicit boolean predicate such as
`(CASE ... END) IS TRUE`, verify its catalog rendering and recomputed Publish
diff, and retain accepted/rejected-row tests. Replacing an existing constraint
still requires the project's reviewed development-change permissions.

Publish can also change associative AND grouping when a BETWEEN expression is
deparsed and reparsed, without changing the constraint's meaning.

**Why:** A validated booking CHECK differed between development and production
only as `(a AND b) AND c` versus `a AND b AND c`. Its text fingerprint changed,
causing a false readiness failure despite equivalent enforcement.

**How to apply:** Rehearse readiness against the published round-trip form as
well as source-generated constraints. Accept only specifically reviewed
equivalent forms; never strip arbitrary parentheses or waive weaker/missing
constraint checks to make readiness pass.

Require actual result rows from read-only production preflights, not just a
successful callback envelope.

**Why:** A preflight referencing a not-yet-published column returned only
`START TRANSACTION` / `ROLLBACK` with `success: true`, without the expected counts.
That response did not prove the data satisfied any constraints.

**How to apply:** Require the expected named rows and counts. Check existing
columns separately; validate newly added nullable-column defaults and checks in
isolated schema tests rather than querying nonexistent production columns.
