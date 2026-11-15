---
name: Managed auth environment boundaries
description: Distinguish production Gmail records from Preview and managed auth popup failures
---

Treat missing Preview Gmail data separately from production delivery failures.

**Why:** A tracked message reported missing in Preview was already marked Sent
in production with its exact RFC Message-ID. Its production owner also had saved
Gmail authorization. Sharing an email address does not share Clerk user IDs,
database records, or mailbox grants across these environments.

**How to apply:** Confirm the message in the correct environment with read-only
queries before changing sync logic. Never merge identities or copy grants between
environments to make the interfaces agree.

Do not treat direct TLS failure on managed Clerk accounts subdomains as a reason
to change DNS or certificates.

**Why:** Managed production authentication uses the app proxy; a user encountered
an accounts-subdomain popup callback that could not establish TLS. Redirect-based
embedded auth avoids relying on that hosted popup endpoint.

**How to apply:** Keep canonical proxy wiring and in-app callback routes intact.
Verify real production Google callbacks separately from synthetic browser login;
neither unit props tests nor development smoke prove production consent success.
In framed Preview, first hand off to a user-opened, same-app top-level tab:
Google SSO can return 403 inside the frame. Keep redirect OAuth there; do not
reintroduce hosted popup callbacks to escape the frame.

Treat a workspace-specific TLS issuer as an inspection-path boundary, not proof
of the public edge certificate.

**Why:** A compatibility-domain probe passed normal sandbox trust but presented
an internal workspace-specific certificate; restricting trust to bundled public
CAs rejected it while the canonical origin passed. Its displayed expiry was not
independent evidence of the public edge certificate's expiry.

**How to apply:** Inspect issuer/trust context before asserting public TLS health
or renewal dates. Where the path presents an internal issuer, seek an independent
external perspective and report the limitation. Do not change DNS or certificates
solely because the sandbox's public-CA-only check failed.
