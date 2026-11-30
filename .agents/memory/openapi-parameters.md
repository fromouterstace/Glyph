---
name: OpenAPI parameter export collisions
description: Orval path/query parameter names can collide between generated schemas and type barrels.
---

With the current Orval configuration, an operation combining path and query
parameters can generate the same `OperationParams` name for its Zod path schema
and its TypeScript query interface. Re-exporting both through the API-Zod barrel
then fails TypeScript even though generation succeeds.

**Why:** This occurred while adding report-recipient lookup. Deleting generated
exports would hide the contract problem and be undone by the next generation.

**How to apply:** For new lookups, use query parameters consistently or configure
distinct generated parameter names. Always run codegen including its chained
library typecheck; do not hand-edit generated files to silence duplicate exports.

Inline operation request bodies can also collide between generated request
interfaces and Zod body exports. Name reusable request schemas in
`components.schemas` rather than correcting generated output.

Date-only wall-clock fields must remain strings. This Orval configuration
coerces `format: date` to JavaScript Dates, which loses the intended local
calendar-date contract.

**Why:** Personalized-sequence generation exposed both failures even though the
OpenAPI document itself validated.

**How to apply:** Use a `YYYY-MM-DD` string pattern for date-only values, and
round-trip actual generated validation results in HTTP tests. Use
`format: date-time` only for real instants.
