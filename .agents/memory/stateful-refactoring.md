---
name: Stateful refactoring
description: Preserve evolving checkpoint identity and asynchronous request boundaries during complexity refactors.
---

When extracting a worker phase, keep the latest durable checkpoint or claim
identity available to its failure handler, not just to its success path.

**Why:** An extraction passed TypeScript and complexity checks but retained the
pre-checkpoint lease in the catch boundary, so provider failures were no longer
persisted. Isolated service tests caught the problem.

**How to apply:** Review every mutable checkpoint crossing a helper boundary.
Preserve the enclosing error boundary or explicitly propagate updated state.
Verify failed-page recovery and lease ownership, not only successful pagination.

Tests should wait for the actual asynchronous request boundary before invoking a
deferred provider response.

**Why:** Extracting asynchronous request preparation introduced a legitimate
microtask boundary; a navigation test attempted to invoke its response resolver
before fetch installed it.

**How to apply:** Keep immediate loading and stale-record exclusion assertions,
then await evidence that the deferred request started. Do not add sleeps, remove
assertions or assume a synchronous render guarantees a network call has begun.

Distinguish type-level dependency coupling from runtime import cycles.

**Why:** A type-inclusive graph can look circular even when the emitted value
graph is acyclic. Conversely, relative-only resolution can miss the frontend's
aliased dependencies and misidentify its most coupled modules.

**How to apply:** Resolve imports with each project's TypeScript configuration,
classify type-only edges separately, and disclose generated-code, dynamic-import
and extension-global exclusions before assigning architectural risk.
