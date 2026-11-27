import { getAuth } from '@clerk/express';
import { Router } from 'express';
import {
  GetSalesforceSettingsResponse,
  UpdateSalesforceSettingsBody,
  UpdateSalesforceSettingsResponse,
  VerifySalesforceConnectionResponse,
} from '@workspace/api-zod';
import { hasSalesforceAdminAccess } from '../lib/salesforce-access';
import {
  SalesforceError,
  verifySalesforceAccess,
} from '../lib/salesforce-provider';
import {
  salesforceSettingsState,
  updateSalesforceSubscription,
} from '../lib/salesforce-settings';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import { logSafeError } from '../lib/logger';

const router = Router();
router.use('/glyph/salesforce', async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const { userId, sessionId } = getAuth(req);
  if (!userId || !sessionId) {
    res
      .status(401)
      .json({ error: 'Sign in to manage your Salesforce activity.' });
    return;
  }
  if (
    !['GET', 'HEAD'].includes(req.method) &&
    !isSameTrustedOrigin(req.get('origin'), getTrustedRequestOrigin(req))
  ) {
    res
      .status(403)
      .json({ error: 'A same-origin browser request is required.' });
    return;
  }
  if (
    ['GET', 'HEAD'].includes(req.method) ||
    (req.method === 'PUT' && req.body?.enabled === false)
  ) {
    next();
    return;
  }
  if (!(await hasSalesforceAdminAccess(userId))) {
    res.status(403).json({
      error:
        'Administrator access is required for the shared Salesforce connection.',
    });
    return;
  }
  next();
});
router.get('/glyph/salesforce/settings', async (req, res) => {
  res.json(
    GetSalesforceSettingsResponse.parse(
      await salesforceSettingsState(getAuth(req).userId!),
    ),
  );
});
router.put('/glyph/salesforce/settings', async (req, res) => {
  const body = UpdateSalesforceSettingsBody.strict().safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Provide an enabled boolean.' });
    return;
  }
  if (body.data.enabled && process.env.NODE_ENV !== 'production') {
    res.status(409).json({
      error:
        'Enable Salesforce activity in published Glyph. Preview never forwards activity.',
    });
    return;
  }
  try {
    res.json(
      UpdateSalesforceSettingsResponse.parse(
        await updateSalesforceSubscription(
          getAuth(req).userId!,
          body.data.enabled,
        ),
      ),
    );
  } catch (error) {
    logSafeError(req.log, error, 'Salesforce setting could not be verified');
    res.status(error instanceof SalesforceError ? 409 : 503).json({
      error:
        error instanceof SalesforceError
          ? `Salesforce unavailable (${error.code}).`
          : 'Could not verify the saved setting. Refresh before retrying.',
    });
  }
});
router.post('/glyph/salesforce/verify', async (req, res) => {
  try {
    await verifySalesforceAccess();
    res.json(VerifySalesforceConnectionResponse.parse({ verified: true }));
  } catch (error) {
    logSafeError(req.log, error, 'Salesforce verification unavailable');
    res.status(error instanceof SalesforceError ? 409 : 503).json({
      error:
        error instanceof SalesforceError
          ? `Salesforce unavailable (${error.code}).`
          : 'Salesforce verification unavailable. No records were created.',
    });
  }
});
export default router;
