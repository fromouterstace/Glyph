---
name: Production recovery evidence
description: User-confirmed recovery window and the boundary between enabled recovery and a verified restoration.
---

On 2026-11-14 the user confirmed that production point-in-time recovery is on
with a seven-day window.

**Why:** The setting was reported directly by the user from the production
database settings; no restoration rehearsal was demonstrated.

**How to apply:** Treat the recovery setting as user-confirmed, but never treat it
as evidence of a successful restore or of a currently available specific restore
point. Do not restore the live database merely to test recovery.
