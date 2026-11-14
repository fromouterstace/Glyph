---
name: Calendar booking conventions
description: Why Glyph booking meetings use Frevana branding and Pacific time
---

The user requested meeting titles in the form **Person's name - Frevana**, even
though the application itself is called Glyph. The person's name is the booker's
submitted name. They also requested Pacific rather than UTC booking times and
confirmation emails for both the organizer and the person booking.

**Why:** These are explicit product requirements. Do not replace Frevana with
Glyph just to match the application's branding, or assume a Google Calendar
invitation guarantees that the organizer received a confirmation email.

**How to apply:** Preserve this booking-specific branding when changing calendar
flows. Use Pacific daylight-saving handling, not a permanently fixed UTC offset,
and do not silently reschedule historical bookings to change their display zone.
