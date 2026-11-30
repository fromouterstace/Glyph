---
name: SDK integration boundaries
description: Connector routing, isolated SDK tests and shared ORM peer contexts.
---

Verify connector-relative paths live instead of copying full provider-documentation
URL paths into a configured proxy.

**Why:** A version-prefixed Firecrawl search path returned 404 through the installed
connector while the relative search route succeeded. Fake-provider tests cannot
establish that routing works.

**How to apply:** Keep source acquisition separately smoke-testable, compare safe
status/shape metadata, and never dump credential-bearing provider exceptions.

Provider mocks must resolve to the same installed SDK as production imports,
and tests should retain an inert endpoint if a mock fails to bind.

**Why:** Workspace-relative module resolution can leave a mocked SDK unmocked,
allowing unintended live AI calls despite a green fake-source test.

**How to apply:** Align SDK resolution in the integration runner and stub
non-routable test configuration before invoking providers. A mock declaration
alone is not proof of network isolation.

Keep optional peer contexts consistent across workspaces that exchange ORM types.

**Why:** An AI SDK transitively introduced OpenTelemetry, which split Drizzle into
distinct peer-context instances; nominal private members then broke otherwise
identical SQL and column types.

**How to apply:** Align the shared dependency context across the API, database and
tooling rather than weakening SQL types with casts or suppressing errors.

Validate both managed Anthropic configuration values before constructing its SDK,
including in workers processing previously queued jobs.

**Why:** The user has both personal and managed credentials. Passing an undefined
managed key can let the SDK use its default personal-key environment variable,
silently changing the intended credential/billing route.

**How to apply:** Missing managed configuration must fail closed, never select the
personal route implicitly. Cover removal of configuration after enqueue as well
as missing configuration on new requests.

Probe native-tool capability before assuming a separate crawler is necessary.

**Why:** Bounded live checks established that native search and fetch work through
the managed Anthropic route; SDK integration status alone did not establish this.

**How to apply:** Verify the exact endpoint/model/tool combination when changing
source providers or upgrading that configuration. Do not repeatedly spend credits
on unchanged capability checks, or change credential/billing routes based on an
untested assumption.
