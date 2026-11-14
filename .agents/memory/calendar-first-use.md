---
name: Calendar first-use consistency
description: Test fresh accounts without saved hours as well as fully configured Calendar accounts
---

Calendar regression coverage must include an owner who has granted access but
has never saved custom hours. Suggestions and booking links must use the same
effective schedule, including displayed defaults.

**Why:** Fixtures that always saved hours concealed a first-use contradiction:
search could return default-hour suggestions while offer creation rejected the
same account for lacking a saved schedule. A successful configured-owner test
was not evidence that the Gmail-first setup worked.

**How to apply:** Exercise the complete search-to-offer path with no schedule
record. Keep custom hours intact, preserve the validated timezone in each offer,
and never turn a missing settings record into an implicit authorization grant.
