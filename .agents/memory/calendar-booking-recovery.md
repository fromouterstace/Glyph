---
name: External Calendar booking recovery
description: Recovery must account for provider-side effects surviving failed local transactions
---

Google event creation and Glyph's database bookkeeping are separate durability
boundaries. Do not infer that no invitation exists from a failed response or a
rolled-back local transaction.

**Why:** An already-created event can make its own retry appear busy. Tests that
always return an empty free/busy response conceal this failure.

**How to apply:** Recovery tests must retain simulated Google side effects and
reflect them in busy ranges. Reconcile an owner-bound event's stable identity,
time instants and guest before accepting recovery; never treat an ambiguous
response as permission to create a different event or resend an invitation.
