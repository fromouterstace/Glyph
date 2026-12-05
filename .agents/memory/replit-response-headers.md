---
name: Replit response-header scope
description: Replit response-header behavior when a static web artifact is served by an Autoscale deployment.
---

Treat `.replit` `deployment.responseHeaders` as unverified until actual HTML responses have been checked for an Autoscale deployment that includes a static web artifact. API middleware or framework headers do not necessarily apply to static HTML served by the deployment edge.

**Why:** Current official documentation recommends response-header configuration for Static and Autoscale deployments, but live checks still found the published HTML without those headers while the API had them. The rules exist in workspace configuration; neither configuration presence nor validation proves they are active on the current published static responses.

**How to apply:** After publishing, inspect actual HTML and API responses separately. If the static response lacks the configured headers, use a supported serving/configuration approach before claiming the browser policy is active.

Keep production HTML on a header-capable serving path, while preserving Vite for
the embedded development Preview.

**Why:** The selected remediation deliberately replaces static production serving
so the document policies are applied by the server. Applying the production
framing ban to Preview would block its embedding.

**How to apply:** Do not revert production to headerless static serving or treat
API headers as document protection. Preserve document, asset, extension-download,
and API routing checks, and verify both published hostnames after release.
Run release document-header checks against a fresh production harness, not the
embedded Vite Preview; a Preview-only header failure must not be “fixed” by
applying a framing ban that prevents embedding.

Do not equate internal startup-probe reachability with public edge routing.

**Why:** The web server's internal `/healthz` route passed fresh-build checks,
but the published edge returned its own 404 for that path on both domains.

**How to apply:** Keep internal web liveness in the fresh-build runtime gate.
Public smoke checks routed API readiness and actual documents/assets; do not
accept an HTML fallback as successful JSON health or silently skip a failing
public application route.

Distinguish the workspace's internal DNS route from the public deployment edge
when a hostname's HTTP behavior differs from its HTTPS behavior.

**Why:** An alias initially refused port 80 through the environment's private
DNS result, but the same hostname returned a valid HTTPS-upgrade redirect when
resolved through public DNS and requested against the public address.

**How to apply:** Before concluding a public deployment lacks an HTTP redirect,
compare DNS resolution and, if needed, use public DNS plus `curl --resolve`
while preserving the exact hostname. Record which route was actually tested.
