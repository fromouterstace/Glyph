---
name: Email conversation rules
description: User-approved grouping and ordering semantics for correspondence
---

Group owner-scoped messages only using verified message references. Display
correspondence chronologically and sort conversations by latest communication.
Unrelated messages must not be merged merely because their subjects match.
Tracking signals must remain attached to their original messages.

Show chronological correspondence before the selected message's details and
tracking history.

**Why:** The user approved putting the conversation first after the original
email appeared missing beneath the reply's details.

**How to apply:** Keep the original and replies discoverable at the top of the
detail view; retain separate per-message tracking below.

**Why:** The user explicitly requested these semantics after the individual-message
list separated replies from their original correspondence.

**How to apply:** Preserve these boundaries in imports, synchronization, list
pagination, and conversation rendering. Matching a conversation never establishes
who loaded a tracking pixel or proves that a human opened the email.

Derive conversation metadata ownership from its referenced message, not a
second stored owner value.

**Why:** A duplicated owner needed a new composite unique key. The migration
generator attempted its foreign key before that key and blocked publishing;
deriving ownership from the existing message key also removes the chance of
inconsistent owner values.

**How to apply:** Anchor all reads and mutations on authenticated, owner-scoped
messages. Scope conversation-key updates through the owner's message IDs;
keys alone are not authorization boundaries. Keep the foreign key to the
message identity and exercise collisions across owners in tests.
