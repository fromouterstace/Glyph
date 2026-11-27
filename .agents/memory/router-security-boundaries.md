---
name: Router security boundaries
description: Express sibling routers do not share router-local authentication or request-origin middleware.
---

Do not rely on sibling mount order to provide shared account security. Nest
dependent handlers after their owning router's guard, or enforce the applicable
guards explicitly in each independent router.

**Why:** Earlier sibling middleware can run and pass control to later routers,
but this is an ordering dependency, not inherited protection. Calling it either
guaranteed inheritance or a demonstrated current bypass overstates the evidence.

**How to apply:** When adding or moving routers, verify the actual middleware
chain and its ordering, preserve session/ownership/origin checks, and prove
cross-site rejection occurs before provider side effects. Test dependent routes
through their owning router without relying on unrelated siblings.

Scope specialized guards to their own URL namespace, not every request that
passes through a mounted router.

**Why:** Express runs router-wide middleware even when no handler in that router
matches. An unscoped Salesforce administrator guard can therefore reject ordinary
users on unrelated Glyph routes and turn anonymous authentication failures into
the wrong permission response.

**How to apply:** Test both protected feature endpoints and unrelated endpoints
with ordinary signed-in and anonymous callers. A specialized integration guard
must not change the rest of the app's authentication behavior.
