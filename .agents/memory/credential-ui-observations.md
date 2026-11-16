---
name: Credential UI observations
description: Prevent accidental credential disclosure through browser test observations.
---

Password-type input masking does not guarantee that browser automation observations omit the input's underlying value.

**Why:** A browser test emitted a synthetic credential from a masked input in its observation transcript. That credential was revoked during the test; no customer credential was used.

**How to apply:** Test with unique synthetic users and revoke every issued test grant. Never ask the tester to return a credential or snapshot a revealed field. Default secret displays should avoid putting the real value into the DOM until explicit user reveal; copying may use ephemeral component state. Do not mistake a visually masked screenshot for proof that observation output is redacted.
