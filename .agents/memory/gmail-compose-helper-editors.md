---
name: Gmail compose helper editors
description: Why Glyph controls can vanish from Gmail compose when Gmail adds extra editable boxes (e.g. Gemini "Describe your change").
---
Gmail composes can contain editable boxes besides the message body, such as Gemini's "Describe your change" prompt. Treat only the `g_editable` body as the outgoing message; never require "exactly one editable box" in a compose.

**Why:** the extension's compose detection counted every contenteditable textbox, so the Gemini prompt made the compose look ambiguous and Glyph controls silently disappeared in the user's real Gmail (Nov 2026).
**How to apply:** when Gmail ships new compose UI, check that detection still identifies the body; never attach controls to helper editors. Fixture evidence is not live-Gmail proof.
