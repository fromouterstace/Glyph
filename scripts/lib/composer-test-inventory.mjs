import assert from 'node:assert/strict';
import { resolve } from 'node:path';

// These suites protect distinct business boundaries; a broad glob alone can
// silently pass after one of them is deleted or excluded from discovery.
export const composerSuites = {
  ui: [
    'artifacts/glyph/tests/company-research.test.tsx',
    'artifacts/glyph/tests/account-security-settings.test.tsx',
    'artifacts/glyph/tests/dashboard-customization.test.tsx',
    'artifacts/glyph/tests/engagement-analysis.test.tsx',
    'artifacts/glyph/tests/dashboard-preferences.test.tsx',
    'artifacts/glyph/tests/overview-stats-customization.test.tsx',
    'artifacts/glyph/tests/lead-file-read.test.tsx',
    'artifacts/glyph/tests/lead-import.test.tsx',
    'artifacts/glyph/tests/crm.test.tsx',
    'artifacts/glyph/tests/salesforce-crm.test.tsx',
    'artifacts/glyph/tests/shell-nav.test.tsx',
    'artifacts/glyph/tests/slack-settings.test.tsx',
    'artifacts/glyph/tests/salesforce-settings.test.tsx',
    'artifacts/glyph/tests/audience-selection.test.tsx',
    'artifacts/glyph/tests/salesforce-sequence-picker.test.tsx',
    'artifacts/glyph/tests/salesforce-report-enrollment.test.tsx',
    'artifacts/glyph/tests/salesforce-copy-preview.test.tsx',
    'artifacts/glyph/tests/sequences.test.tsx',
    'artifacts/glyph/tests/activity-outbound-queue.test.tsx',
    'artifacts/glyph/tests/sequence-creation-wizard.test.tsx',
    'artifacts/glyph/tests/sequence-groups.test.tsx',
    'artifacts/glyph/tests/error-state.test.tsx',
    'artifacts/glyph/tests/query-refresh.test.tsx',
    'artifacts/glyph/tests/admin-settings.test.tsx',
    'artifacts/glyph/tests/library-preview.test.tsx',
    'artifacts/glyph/tests/library-upload.test.tsx',
    'artifacts/glyph/tests/library-pdf-preview.test.tsx',
    'artifacts/glyph/tests/library-pdf-render.test.tsx',
    'artifacts/glyph/tests/session-recovery.test.tsx',
    'artifacts/glyph/tests/app-paths.test.tsx',
    'artifacts/glyph/tests/public-home.test.tsx',
    'artifacts/glyph/tests/anthropic-sdr.test.tsx',
    'artifacts/glyph/tests/app-session-bridge.test.tsx',
    'artifacts/glyph/tests/directory-search.test.tsx',
    'artifacts/glyph/tests/directory-pagination.test.tsx',
    'artifacts/glyph/tests/companies-list.test.tsx',
    'artifacts/glyph/tests/company-profile.test.tsx',
    'artifacts/glyph/tests/company-detail.test.tsx',
    'artifacts/glyph/tests/company-validation.test.tsx',
    'artifacts/glyph/tests/message-reply.test.tsx',
    'artifacts/glyph/tests/conversation.test.tsx',
    'artifacts/glyph/tests/label-import.test.tsx',
    'artifacts/glyph/tests/contact-profile.test.tsx',
    'artifacts/glyph/tests/contacts-list.test.tsx',
    'artifacts/glyph/tests/contact-navigation.test.tsx',
    'artifacts/glyph/tests/auth-form.test.tsx',
    'artifacts/glyph/tests/auth-gate.test.tsx',
    'artifacts/glyph/tests/protected-page.test.tsx',
    'artifacts/glyph/tests/extension-download.test.tsx',
    'artifacts/glyph/tests/gmail-authorization.test.tsx',
    'artifacts/glyph/tests/gmail-sync.test.tsx',
    'artifacts/glyph/tests/calendar-availability.test.tsx',
    'artifacts/glyph/tests/public-calendar-booking.test.tsx',
    'artifacts/glyph/tests/message-summary.test.tsx',
    'artifacts/glyph/tests/email-list-panel.test.tsx',
    'artifacts/glyph/tests/forms.test.tsx',
    'artifacts/glyph/tests/rich-editor.test.tsx',
    'artifacts/glyph/tests/salesforce-field-insert.test.tsx',
    'artifacts/glyph/tests/attachments.test.tsx',
    'artifacts/glyph/tests/composer-delivery.test.tsx',
    'artifacts/glyph/tests/individual-review.test.tsx',
    'artifacts/glyph/tests/individual-archive.test.tsx',
    'artifacts/glyph/tests/individual-bulk-schedule.test.tsx',
    'artifacts/glyph/tests/individual-step-two-schedule.test.tsx',
    'artifacts/glyph/tests/individual-bulk-signature.test.tsx',
    'artifacts/glyph/tests/individual-draft-import.test.tsx',
    'artifacts/glyph/tests/csv-repair.test.tsx',
    'artifacts/glyph/tests/csv-repair-flow.test.tsx',
    'artifacts/glyph/tests/csv-repair-review.test.tsx',
    'artifacts/glyph/tests/individual-sequences-page.test.tsx',
    'artifacts/glyph/tests/individual-bulk-approval.test.tsx',
  ],
  integration: [
    'scripts/tests/company-research.integration.test.mjs',
    'scripts/tests/gmail-connector-sdk.integration.test.mjs',
    'scripts/tests/salesforce-connector-sdk.integration.test.mjs',
    'scripts/tests/salesforce-connection-check.integration.test.mjs',
    'scripts/tests/salesforce-report.browser.e2e.test.mjs',
    'scripts/tests/crm.integration.test.mjs',
    'scripts/tests/slack-alerts.integration.test.mjs',
    'scripts/tests/discord-alerts.integration.test.mjs',
    'scripts/tests/engagement.integration.test.mjs',
    'scripts/tests/salesforce.integration.test.mjs',
    'scripts/tests/salesforce-quota.integration.test.mjs',
    'scripts/tests/salesforce-leads.integration.test.mjs',
    'scripts/tests/csv-repair.integration.test.mjs',
    'scripts/tests/csv-repair-explanation.integration.test.mjs',
    'scripts/tests/salesforce-reports.integration.test.mjs',
    'scripts/tests/salesforce-crm.integration.test.mjs',
    'scripts/tests/salesforce-lead-status.integration.test.mjs',
    'scripts/tests/salesforce-lead-conversion.integration.test.mjs',
    'scripts/tests/calendar-salesforce-conversions.integration.test.mjs',
    'scripts/tests/salesforce-fields.integration.test.mjs',
    'scripts/tests/sequences.integration.test.mjs',
    'scripts/tests/sequence-groups.integration.test.mjs',
    'scripts/tests/proxy-keepalive.integration.test.mjs',
    'scripts/tests/companies.integration.test.mjs',
    'scripts/tests/web-replies.integration.test.mjs',
    'scripts/tests/conversations.integration.test.mjs',
    'scripts/tests/contact-detail.integration.test.mjs',
    'scripts/tests/gmail-label-import.integration.test.mjs',
    'scripts/tests/calendar-availability-booking.integration.test.mjs',
    'scripts/tests/gmail-oauth.integration.test.mjs',
    'scripts/tests/mcp-oauth.integration.test.mjs',
    'scripts/tests/mcp-shared-reads.integration.test.mjs',
    'scripts/tests/mcp-company-research.integration.test.mjs',
    'scripts/tests/individual-sequences.integration.test.mjs',
    'scripts/tests/mailbox-identity.integration.test.mjs',
    'scripts/tests/clerk-proxy.integration.test.mjs',
    'scripts/tests/system-admin.integration.test.mjs',
    'scripts/tests/account-security.integration.test.mjs',
    'scripts/tests/tracking-journey.integration.test.mjs',
    'scripts/tests/rich-composer.integration.test.mjs',
    'scripts/tests/web-recipients.integration.test.mjs',
    'scripts/tests/composer-origin.integration.test.mjs',
    'scripts/tests/router-boundaries.integration.test.mjs',
    'scripts/tests/message-lifecycle.integration.test.mjs',
    'scripts/tests/retained-state.integration.test.mjs',
    'scripts/tests/owner-isolation.integration.test.mjs',
    'scripts/tests/owner-context.integration.test.mjs',
    'scripts/tests/library.integration.test.mjs',
    'scripts/tests/connector-failures.integration.test.mjs',
    'scripts/tests/anthropic-skills.integration.test.mjs',
  ],
};

export const requiredRunners = {
  'test:contracts': [
    'test-gmail-extension.mjs',
    'test-gmail-background.mjs',
    'tracking-origin.contract.test.mjs',
    'monitoring.contract.test.mjs',
    'casing.contract.test.mjs',
    'web-serving.contract.test.mjs',
    'contact-navigation.contract.test.mjs',
    'company-navigation.contract.test.mjs',
    'runtime-gates.contract.test.mjs',
    'calendar-booking-inventory.contract.test.mjs',
    'mcp-security.contract.test.mjs',
    'mcp-inventory.contract.test.mjs',
    'source-structure.contract.test.mjs',
    'regression-inventory.contract.test.mjs',
  ],
  'test:integration': [
    'database.integration.test.mjs',
    'database-integrity.integration.test.mjs',
    'database-publish-repair.integration.test.mjs',
    'sequence-support-keys.integration.test.mjs',
    'test:services',
    'test:process',
    'test:alert-queue',
  ],
  'test:alert-queue': ['test-alert-queue.integration.test.mjs'],
  'test:process': ['server-process.integration.test.mjs'],
  'test:services': ['vitest.integration.config.mts'],
  'test:tracking-http': ['test-tracking-http.mjs', 'test-mcp-http.mjs'],
  'test:http-isolated': ['runtime-check.mjs', '--http-only'],
  'test:mcp': [
    'test-mcp-security.mjs',
    'mcp-security.contract.test.mjs',
    'mcp-inventory.contract.test.mjs',
    'tests/mcp-oauth.integration.test.mjs',
    'tests/mcp-shared-reads.integration.test.mjs',
    'tests/mcp-company-research.integration.test.mjs',
  ],
  'test:runtime': ['runtime-check.mjs'],
  'test:gates': [
    'quality-gates.integration.test.mjs',
    'source-policy.integration.test.mjs',
    'runner-discovery.integration.test.mjs',
  ],
  'test:gmail-extension': [
    'test-gmail-extension.mjs',
    'test-gmail-background.mjs',
  ],
};

export function assertRunnerInventory(scripts) {
  for (const [runner, required] of Object.entries(requiredRunners)) {
    const tokens = (scripts[runner] ?? '').split(/\s+/);
    for (const suite of required)
      assert.ok(
        tokens.includes(suite),
        `${runner} omits required test boundary: ${suite}`,
      );
  }
  assert.ok(
    scripts['test:gmail-extension']?.startsWith('tsx --test '),
    'Standalone extension contracts require the TypeScript-aware runner',
  );
}

export function assertComposerInventory(layer, discovered, root) {
  assert.ok(composerSuites[layer], `Unknown composer test layer: ${layer}`);
  assert.ok(Array.isArray(discovered), 'Invalid Vitest discovery report');
  const files = new Set(discovered.map(({ file }) => resolve(root, file)));
  const missing = composerSuites[layer].filter(
    (file) => !files.has(resolve(root, file)),
  );
  assert.equal(
    missing.length,
    0,
    `Required composer ${layer} suites missing from discovery:\n${missing.join('\n')}`,
  );
}

/** New files need review as well as discovery; deletion is caught above. */
export function assertReviewedSuiteInventory(layer, files) {
  assert.ok(composerSuites[layer], `Unknown test layer: ${layer}`);
  const reviewed = new Set(composerSuites[layer]);
  const missing = files.filter((file) => !reviewed.has(file));
  assert.equal(
    missing.length,
    0,
    `Unreviewed ${layer} regression suites must be pinned:\n${missing.join('\n')}`,
  );
}

export function assertDedicatedSuiteInventory(files) {
  const reviewed = new Set(Object.values(requiredRunners).flat());
  const missing = files.filter(
    (file) =>
      /\.(?:contract|integration|e2e)\.test\.mjs$/.test(file) &&
      !reviewed.has(file),
  );
  assert.equal(
    missing.length,
    0,
    `Dedicated suites need a reviewed runner: ${missing.join(', ')}`,
  );
}
