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
