# Threaded-reply regression audit

Date: 2026-11-11. Scope: the newly implemented web-composer Reply/Reply all flow,
its shared send path, and the tests and gates that protect it. This is not a
claim to have exhaustively tested every application behavior.

## Findings addressed

| Gap                                                               | Change and permanent protection                                                                                                                                                             |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reply tests could disappear while broad runners stayed green      | Required unit/UI/service discovery inventories now include the reply suites. Existing omission negative controls exercise each new boundary.                                                |
| The reply-header helper was outside the required coverage sources | Added it to the risk-weighted coverage inventory and executable coverage report. Its current line, branch and function coverage is 100%.                                                    |
| Gmail metadata was trusted through a TypeScript cast              | Runtime schema validation now rejects malformed JSON, wrong types, missing/blank thread IDs and malformed header arrays with a controlled 502 before draft creation or sending.             |
| Polling coverage used a stand-in composition                      | Actual `ConversationTrail` tests now retain edited reply text through changed entries, loading, errors and restored results. Keyed message changes and round trips reset the old session.   |
| Reply creation controls lacked a pending-state assertion          | Both Reply and Reply all are tested as disabled while creation is pending.                                                                                                                  |
| Send safety was not fully exercised with persisted reply context  | Added real Express/isolated PostgreSQL cases for archived/changed/foreign parents, second-generation RFC ancestry, concurrent sends, interrupted responses and explicit provider rejection. |
| Smoke protected only anonymous reply drafting                     | Expanded to invalid bearer tokens, spoofed owner/test headers and combined credentials. Negative controls detect a wrongly accepted write.                                                  |
| Release-chain failure propagation covered smoke only              | Negative controls now independently fail quality, integration, HTTP and smoke and require the full chain to exit unsuccessfully.                                                            |

## Safety rules exercised

- Reply/Reply all derive recipients from the authenticated owner's Gmail
  metadata, exclude the connected sender, deduplicate visible recipients and
  never automatically expose Bcc. Reply-To, sent-message Cc fallback and the
  100-recipient boundary have focused unit cases.
- Clients cannot supply the owner, Gmail thread or reference chain to the reply
  creation endpoint. Invalid modes fail before reading message metadata.
  Authentication may still read the Gmail profile.
- Drafts retain rich content after saving/reopening, keep their subject locked,
  start without the original body/files and receive their own pixel identity.
- An unavailable or mismatched parent must leave the saved draft unsent.
  Tracking events remain on their original messages.
- RFC In-Reply-To/References and Gmail threadId survive later replies in a
  conversation. Repeated/concurrent send actions do not submit duplicate mail.
- Interrupted or server-rejected sends remain uncertain. No retry is automatic;
  explicit client rejection requires editing/saving before another attempt.

## Verification evidence

The existing 50/100/150/200-line unit/contract/integration/E2E limits, bans on
hidden/focused tests, strict types, lint, formatting and database safety checks
remain enforced. Tests use synthetic data and isolated database schemas.

| Check                             | Result                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                      | Passed: 305 unit/CLI, 81 contracts, 106 UI and 16 gate-negative tests, plus static/discovery checks.                            |
| Selected critical-source coverage | 99.16% lines, 97.84% branches, 100% functions. These figures apply only to the inventoried critical sources, not the whole app. |
| PostgreSQL contracts              | 25 passed.                                                                                                                      |
| Service integration               | 156 cases passed across the full run and focused correction rerun; 25 belong to threaded replies.                               |
| Process/recovery integration      | 9 passed.                                                                                                                       |
| `pnpm check:http`                 | 38 passed against the restarted development API.                                                                                |
| `pnpm check:smoke`                | Passed, including all four denied reply-creation credential modes.                                                              |
| API build/start                   | Managed workflow rebuilt successfully and served readiness plus HTTP/smoke checks.                                              |

Three new malformed-mode tests initially rejected the legitimate authentication
profile request. Their assertion was corrected to prohibit **message** reads,
then all 25 reply cases passed. The other 131 service cases had already passed;
they were not unnecessarily repeated. The process stage, initially blocked by
that failing suite, was then run and passed.

The earlier implementation's synthetic desktop/mobile browser save/reopen
journey and production web build remain evidence for the unchanged UI.
This audit did not repeat the browser journey or send a real Gmail message.
The runtime change was provider-response validation, verified with real routes
and PostgreSQL plus controlled provider responses.

## Limits and release requirements

Passing tests and high coverage **do not establish a regression probability
below 1%**, nor prove correctness against every Gmail/provider response.
No real recipient delivery, production schema change or publication was
performed by this audit.

- Publish the runtime validation change through the normal Publish flow.
- Verify live Gmail threading only with explicit permission to send between
  controlled test inboxes. Provider mocks do not prove live delivery.
- The checked-in GitHub quality workflow runs build/quality and integration,
  but not the separate running-app HTTP/smoke stages. Those stages passed
  locally; remote scheduling and branch-protection enforcement remain
  unverified. Supplying valid CI Clerk configuration is required before
  enabling real-server HTTP checks remotely. Never bypass auth to make CI pass.
- Use the existing release-observation process to record actual regressions;
  do not infer a production failure rate from test counts or selected coverage.
