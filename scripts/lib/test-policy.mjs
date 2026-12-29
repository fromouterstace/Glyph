export const criticalModules = [
  'company-research-policy',
  'account-security',
  'sequence-personalization',
  'crm-lead-csv',
  'crm-lead-validation',
  'crm-policy',
  'company-policy',
  'conversation-evidence',
  'native-verification',
  'reply-matching',
  'tracking-origin',
  'tracking-pixel',
  'gmail-rate-limit',
  'reply-header-scan',
  'request-log',
  'proxy-deadline',
  'message-presentation',
  'database-readiness',
  'database-access',
  'owner-database',
  'composer-policy',
  'email-html',
  'mime-message',
  'email-content',
  'html-links',
  'web-recipients',
  'web-reply-headers',
  'system-admin',
  'gmail-label-parser',
  'mcp-oauth-policy',
  'mcp-rate-limit',
];

// Discovery is a separate invariant from coverage percentages: absent tests
// must not silently reduce the suite that produces a green report.
export const requiredUnitSuites = [
  'test-company-research.mjs',
  'test-account-security.mjs',
  'test-suite-declarations.mjs',
  'test-object-storage-auth.mjs',
  'test-sequence-personalization.mjs',
  'test-individual-sequences.mjs',
  'test-crm-lead-csv.mjs',
  'test-crm-policy.mjs',
  'test-documentation-policy.mjs',
  'test-source-structure.mjs',
  'test-alerts.mjs',
  'test-calendar-availability.mjs',
  'test-calendar-booking-content.mjs',
  'test-calendar-provider-error.mjs',
  'test-calendar-bridge.mjs',
  'test-change-monitors.mjs',
  'test-private-route-discovery.mjs',
  'test-company-policy.mjs',
  'test-conversation-evidence.mjs',
  'test-database-safety.mjs',
  'test-publish-repair-approval.mjs',
  'test-database-access.mjs',
  'test-owner-database.mjs',
  'test-bundle-budget.mjs',
  'test-api-build-policy.mjs',
  'test-runtime-probes.mjs',
  'test-branch-protection.mjs',
  'test-document-security.mjs',
  'test-published-smoke.mjs',
  'test-built-assets.mjs',
  'test-composer-delivery.mjs',
  'test-composer-test-inventory.mjs',
  'test-coverage-inventory.mjs',
  'test-database-readiness.mjs',
  'test-email-content.mjs',
  'test-extension-archive.mjs',
  'test-gmail-rate-limit.mjs',
  'test-gmail-egress.mjs',
  'test-gmail-label-parser.mjs',
  'test-health-probe.mjs',
  'test-message-presentation.mjs',
  'test-native-verification.mjs',
  'test-quality-policy.mjs',
  'test-release-regression.mjs',
  'test-reply-matching.mjs',
  'test-request-log.mjs',
  'test-proxy-deadline.mjs',
  'test-session-health.mjs',
  'test-operation-timing.mjs',
  'test-runtime-warnings.mjs',
  'test-security-notices.mjs',
  'test-rich-composer.mjs',
  'test-route-chunks.mjs',
  'test-smoke-assets.mjs',
  'test-contact-smoke.mjs',
  'test-smoke-checks.mjs',
  'test-system-admin.mjs',
  'test-tracking-origin.mjs',
  'test-tracking-pixel.mjs',
  'test-web-recipients.mjs',
  'test-web-replies.mjs',
  'test-mcp-security.mjs',
];

export const requiredQualityChains = {
  check: [
    'check:database',
    'check:docs',
    'check:structure',
    'check:complexity',
    'lint',
    'format:check',
    'typecheck',
    'check:composer',
    'check:extension',
    'test',
    'check:gates',
  ],
  'check:all': ['check', 'check:integration', 'check:runtime'],
};

export function assertQualityChainInventory(scripts) {
  for (const [runner, required] of Object.entries(requiredQualityChains)) {
    const stages = (scripts[runner] ?? '').split(/\s*&&\s*/).map((stage) => {
      const match = stage.trim().match(/^pnpm (?:run )?([\w:-]+)$/);
      if (!match)
        throw new Error(
          `${runner} must use fail-closed pnpm stages joined by &&`,
        );
      return match[1];
    });
    let position = -1;
    for (const stage of required) {
      const next = stages.indexOf(stage, position + 1);
      if (next <= position)
        throw new Error(`${runner} omits or reorders required gate: ${stage}`);
      position = next;
    }
  }
}

export function assertUnitInventory(files) {
  const missing = requiredUnitSuites.filter((name) => !files.includes(name));
  if (missing.length)
    throw new Error(`Required unit suites missing: ${missing.join(', ')}`);
  const unreviewed = files.filter((name) => !requiredUnitSuites.includes(name));
  if (unreviewed.length)
    throw new Error(
      `Unit suites need regression inventory review: ${unreviewed.join(', ')}`,
    );
}

export function unitFiles(names) {
  return names
    .filter(
      (name) =>
        (/^test-.*\.mjs$/.test(name) || /\.test\.mjs$/.test(name)) &&
        !name.includes('.integration.') &&
        !name.includes('.contract.') &&
        !name.includes('.e2e.') &&
        name !== 'test-tracking-http.mjs' &&
        name !== 'test-mcp-http.mjs' &&
        !['test-gmail-background.mjs', 'test-gmail-extension.mjs'].includes(
          name,
        ),
    )
    .sort();
}
