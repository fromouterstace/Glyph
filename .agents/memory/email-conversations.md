---
name: Email conversation rules
description: User-approved grouping and ordering semantics for correspondence
---

Group owner-scoped messages only using verified message references. Display
correspondence chronologically and sort conversations by latest communication.
Unrelated messages must not be merged merely because their subjects match.
Tracking signals must remain attached to their original messages.

**Why:** The user explicitly requested these semantics after the individual-message
list separated replies from their original correspondence.

**How to apply:** Preserve these boundaries in imports, synchronization, list
pagination, and conversation rendering. Matching a conversation never establishes
who loaded a tracking pixel or proves that a human opened the email.
