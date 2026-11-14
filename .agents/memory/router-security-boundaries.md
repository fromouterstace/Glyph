---
name: Router security boundaries
description: Express sibling routers do not share router-local authentication or request-origin middleware.
---

Treat each independently mounted Express router as a separate security boundary;
do not assume another router's middleware protects it.

**Why:** Native Gmail handlers checked user identity but mistakenly claimed
same-origin protection inherited from a sibling router. Express router-local
middleware does not run for sibling routes.

**How to apply:** When adding routers, explicitly enforce the applicable session,
ownership and same-origin checks, and prove cross-site rejection occurs before
provider side effects.
