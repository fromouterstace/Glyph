---
name: Upload security provider decision
description: Why uploaded documents use Cloudmersive and why their originals must remain retained.
---

Use Cloudmersive for upload antivirus scanning and document reconstruction; do
not silently substitute another external processor or a public sample-sharing
service.

**Why:** The user selected Cloudmersive after being told that it receives full
private-file contents and may require paid API access. This is the operator's
provider choice, not proof of legal compliance or working provider credentials.

**How to apply:** Keep provider configuration server-only, fail closed when
inspection cannot be verified, and preserve original documents rather than
silently overwriting them with reconstructed output. Confirm real provider
access separately from mocked contract tests.
