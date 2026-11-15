---
name: Private PDF preview boundary
description: Why PDF previews use local page rendering rather than browser-native embeds
---

Do not embed private PDFs in fully sandboxed iframes or remove sandboxing as a
preview repair. Use a locally bundled renderer on authenticated immutable bytes.

**Why:** Chromium blocks its native PDF plugin in sandboxed frames, leaving a
broken-document panel even when the download succeeded. A mounted iframe unit
test did not catch the failure. The document CSP's report-only frame directive
was not the cause.

**How to apply:** Keep uploaded content inert and download headers restrictive;
render only PDF page graphics without activating document scripts or forms.
Verify actual PDF bitmap output, error/cancellation states, and the built worker's
HTTP availability. Vite must emit a worker JavaScript asset accepted by the
production server, not an unserved raw `.mjs` URL. Keep viewer code deferred.
