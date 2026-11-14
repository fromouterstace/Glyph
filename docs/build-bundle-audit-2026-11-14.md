# Build and bundle audit — November 14, 2026

## Changes

- The Emails route now uses a safe, allowlisted HTML renderer for stored email
  bodies. It creates React elements from inert parsed nodes; unsupported tags,
  active content, event attributes, unsafe URL schemes, and unapproved styles
  are not rendered. The TipTap editor is now confined to a deferred composer
  chunk, loaded only when a user opens, edits, or replies to a draft.
- Shared email-body styles moved to the application stylesheet rather than
  being inserted by each rich-text component.
- The release route-chunk check enforces initial-app, Emails first-load graph,
  route-entry and composer byte budgets; it also fails if the composer becomes a
  static import.
- The API build now externalizes only native addon files, `pg-native`, and
  Google Cloud Storage. The previous 72-entry list included dozens of unrelated
  optional packages not used by this server build.
- Production API source maps remain linked for stack mapping but omit
  `sourcesContent`. Development builds keep original source text. The release
  and root build commands set `NODE_ENV=production` for artifact builds only,
  after checks complete.

## Measured output

From the same production build configuration:

| Output                          |                     Before |                      After | Result                                            |
| ------------------------------- | -------------------------: | -------------------------: | ------------------------------------------------- |
| Emails route chunk              | 495,196 B / 156,026 B gzip |   58,920 B / 19,520 B gzip | 88% less route code, 88% less compressed          |
| Composer chunk                  |   included in Emails route | 439,070 B / 139,580 B gzip | Deferred until compose, edit or reply             |
| API main source map             |                7,112,718 B |                2,092,212 B | 70% smaller; mappings retained                    |
| API production `sourcesContent` |                   Included |                    Omitted | Original source text no longer duplicated in maps |

The initial shared browser chunks (application entry, React and Clerk) were not
changed. The rich editor remains a large download when actually composing; this
audit did not minify or remove it.

## Verification and limits

- Route-chunk checks confirm every protected page remains lazy and the composer
  is absent from the Emails route's static dependency graph.
- Initial-app, Emails graph, route-entry and composer size budgets have
  pass/fail controls, including an oversized shared-dependency negative case.
- Rich-email tests cover formatting, clickable safe links, updates, unsafe URLs,
  event attributes, active tags and style allowlisting.
- `scripts/test-api-build-policy.mjs` locks the small external allowlist and
  checks development/production source-map behavior. The API build itself
  inspects its emitted map and fails if production includes `sourcesContent`,
  development loses source text, or mappings are absent.
- The build does not change API behavior or remove dependencies from package
  manifests. No production publish was performed.
