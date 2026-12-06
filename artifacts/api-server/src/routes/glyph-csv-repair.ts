import { Router } from 'express';
import { getAuth } from '@clerk/express';
import {
  ReviewSalesforceCsvRepairBody,
  ReviewSalesforceCsvRepairResponse,
} from '@workspace/api-zod';
import { hasSalesforceAdminAccess } from '../lib/salesforce-access';
import {
  isSameTrustedOrigin,
  getTrustedRequestOrigin,
} from '../middlewares/clerkProxyMiddleware';
import { lookupCsvRepairs } from '../lib/csv-repair-salesforce';
import { explainCsvRepairs } from '../lib/csv-repair-explanation';
import { BoundedWindowRateLimit } from '../lib/mcp-rate-limit';
import { respondToSalesforceQuota } from '../lib/salesforce-lead-failure';
import { SalesforceError } from '../lib/salesforce-provider';
import { logSafeError } from '../lib/logger';

const router = Router();
const budget = new BoundedWindowRateLimit(4, 60_000, 1000);
// Independently protect this router as well as its parent mount.
router.post('/glyph/salesforce/csv-repair', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'private, no-store');
  const { userId, sessionId } = getAuth(req);
  if (!userId || !sessionId) {
    res.status(401).json({ error: 'Sign in to review CSV repairs.' });
    return;
  }
  if (
    !isSameTrustedOrigin(req.get('origin'), getTrustedRequestOrigin(req)) ||
    !(await hasSalesforceAdminAccess(userId))
  ) {
    res
      .status(403)
      .json({ error: 'A same-origin administrator request is required.' });
    return;
  }
  const input = ReviewSalesforceCsvRepairBody.strict().safeParse(req.body);
  if (!input.success) {
    res.status(400).json({
      error: 'Provide an organization and 1–200 bounded CSV row lookups.',
    });
    return;
  }
  if (!budget.take(userId)) {
    res.set('Retry-After', '60').status(429).json({
      error:
        'CSV repair lookup limit reached. Wait one minute before a deliberate retry.',
    });
    return;
  }
  try {
    const result = await lookupCsvRepairs(input.data);
    if (!(await hasSalesforceAdminAccess(userId))) {
      res.status(403).json({
        error: 'Administrator access changed. No repairs were returned.',
      });
      return;
    }
    const explanation = await explainCsvRepairs(result.findings);
    res.json(
      ReviewSalesforceCsvRepairResponse.parse({ ...result, ...explanation }),
    );
  } catch (error) {
    if (respondToSalesforceQuota(res, error)) return;
    logSafeError(req.log, error, 'CSV repair lookup failed safely');
    res.status(error instanceof SalesforceError ? 409 : 503).json({
      error:
        'Salesforce CSV verification could not complete safely. Check the connection and organization, then retry deliberately. No CSV, Salesforce records or drafts were changed.',
    });
  }
});
export default router;
