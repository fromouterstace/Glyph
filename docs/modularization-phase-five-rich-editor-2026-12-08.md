# Phase 5 — Rich editor boundaries

**Date:** 2026-12-08  
**Scope:** Separate rich-editor configuration, pure content transformations,
editor state, and toolbar presentation without changing the saved message format
or either editor consumer.

## Changes

- Moved supported font values, safe URL normalization, escaped legacy
  plain-text conversion, and rich-document-to-plain-text conversion into a
  dependency-light content module.
- Isolated the existing Tiptap extension list and its email-specific
  configuration.
- Moved editor initialization, mount-scoped content, calendar insertion,
  Salesforce literal-text insertion, and `onChange` conversion into a focused
  hook.
- Split the formatting toolbar and its mark, font, block, and history groups
  from the editor shell.
- Kept `RichEmailEditor` as a compatibility component that re-exports its
  existing public helper and type names. The web composer and sequence step
  consumers retain the same component props and output contract.

## Preserved behavior

- Saved HTML takes precedence over legacy plain text. Plain text is escaped
  before becoming paragraphs and line breaks. The editor initializes once per
  mount so polling does not replace unsaved edits; a keyed parent session still
  resets it.
- The HTML/plain-text callback continues to preserve formatting in HTML, expose
  paragraphs and breaks as text, include safe link destinations in plain text,
  and report an empty HTML body as an empty string.
- Links remain limited to HTTP, HTTPS, and mailto, reject embedded credentials,
  and retain the existing safe target/rel attributes. Unsupported editor nodes
  and styles remain excluded by the same Tiptap configuration and server-side
  sanitizer.
- Calendar insertions append at the end; Salesforce insertions remain literal
  text at the saved caret/selection and do not interpret HTML-looking content.
  Insert IDs still prevent duplicate insertion during rerenders.
- Composer fields, sequence copy and timing, attachment IDs, private storage,
  and finalized attachment generations were not changed. Existing attachment
  upload and generation regression tests remain in the project.

## Validation

- Focused run: **80 tests passed** across six suites covering rich editor
  controls, sequences, composer forms, Salesforce insertion, attachments, and
  composer delivery.
- Full workspace `pnpm check`: passed, including **420 Glyph UI tests**,
  **147 contract tests**, **30 quality-gate tests**, typecheck, lint, formatting,
  source structure, and extension parity.
- Source structure passed with **783 modules scanned** and **zero production
  value-import cycles**.
- Production artifact build passed. Route budgets remained within limits:
  initial app graph **518/600 KiB**, Emails **30/120 KiB**, Emails first load
  **585/700 KiB**, composer **17/520 KiB**. The packaged extension matched all
  16 reviewed source files; asset and production HTTP checks passed.
- Documentation links and maintained commands passed the offline documentation
  gate after this report was added.

## Evidence limits

The component tests use isolated editor state and mocked providers. No live
Salesforce or Gmail session, attachment upload, approval, or email send was
performed for this refactor.
