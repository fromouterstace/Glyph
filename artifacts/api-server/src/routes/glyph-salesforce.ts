import { getAuth } from '@clerk/express';
import { Router } from 'express';
import {
  GetSalesforceSettingsResponse,
  UpdateSalesforceSettingsBody,
  UpdateSalesforceSettingsResponse,
  VerifySalesforceConnectionResponse,
  ListSalesforceLeadsQueryParams,
  ListSalesforceLeadsResponse,
  EnrollSalesforceLeadsBody,
  EnrollSalesforceLeadsResponse,
  PreviewSalesforceSequenceBody,
  PreviewSalesforceSequenceResponse,
} from '@workspace/api-zod';
import { hasSalesforceAdminAccess } from '../lib/salesforce-access';
import {
  SalesforceError,
  verifySalesforceAccess,
} from '../lib/salesforce-provider';
import {
  salesforceSettingsState,
  updateSalesforceCalendarClickSubscription,
  updateSalesforceSubscription,
} from '../lib/salesforce-settings';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import { logSafeError } from '../lib/logger';
import { listSalesforceLeadPage } from '../lib/salesforce-leads';
import {
  enrollSelectedSalesforceLeads,
  previewSalesforceSequenceCopy,
} from '../lib/salesforce-lead-enrollment';
import { SequenceError } from '../lib/sequences';
import { logEnrollmentRejection } from '../lib/sequence-enrollment-diagnostics';
import fieldRouter from './glyph-salesforce-fields';
import reportRouter from './glyph-salesforce-reports';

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
    (req.method === 'PUT' &&
      (req.body?.enabled === false ||
        req.body?.calendarClickEnabled === false) &&
      req.body?.enabled !== true &&
      req.body?.calendarClickEnabled !== true)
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
  if (
    !body.success ||
    !Object.keys(body.data).length ||
    (body.success &&
      body.data.enabled !== undefined &&
      body.data.calendarClickEnabled !== undefined) ||
    (body.success &&
      body.data.calendarClickUrl !== undefined &&
      body.data.calendarClickEnabled !== true)
  ) {
    res.status(400).json({ error: 'Provide one Salesforce setting update.' });
    return;
  }
  if (
    (body.data.enabled === true || body.data.calendarClickEnabled === true) &&
    process.env.NODE_ENV !== 'production'
  ) {
    res.status(409).json({
      error:
        'Enable Salesforce workflows in published Glyph. Preview never forwards activity.',
    });
    return;
  }
  try {
    if (body.data.enabled !== undefined) {
      res.json(
        UpdateSalesforceSettingsResponse.parse(
          await updateSalesforceSubscription(
            getAuth(req).userId!,
            body.data.enabled,
          ),
        ),
      );
      return;
    }
    res.json(
      UpdateSalesforceSettingsResponse.parse(
        await updateSalesforceCalendarClickSubscription(
          getAuth(req).userId!,
          body.data.calendarClickEnabled ?? true,
          body.data.calendarClickUrl,
        ),
      ),
    );
  } catch (error) {
    logSafeError(req.log, error, 'Salesforce setting could not be verified');
    const code = error instanceof SalesforceError ? error.code : null;
    res.status(error instanceof SalesforceError ? 409 : 503).json({
      error:
        code === 'email_alert_consent_required'
          ? 'Enable Glyph email alerts before enabling calendar-click notifications.'
          : code === 'invalid_calendar_click_url'
            ? 'Enter a valid HTTPS calendar URL without credentials or a fragment.'
            : code
              ? `Salesforce unavailable (${code}).`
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
router.get('/glyph/salesforce/leads', async (req, res) => {
  // GET settings is owner-readable; shared Salesforce records are not.
  if (!(await hasSalesforceAdminAccess(getAuth(req).userId!))) {
    res.status(403).json({
      error:
        'Glyph administrator access is required to browse Salesforce Leads.',
    });
    return;
  }
  const input = ListSalesforceLeadsQueryParams.strict().safeParse(req.query);
  if (!input.success || /\p{Cc}/u.test(input.data.search ?? '')) {
    res.status(400).json({
      error:
        'Provide a search of at most 100 characters and a valid Lead cursor.',
    });
    return;
  }
  try {
    res.json(
      ListSalesforceLeadsResponse.parse(
        await listSalesforceLeadPage(input.data.search ?? '', input.data.after),
      ),
    );
  } catch (error) {
    logSafeError(req.log, error, 'Salesforce lead search unavailable');
    res.status(503).json({
      error:
        'Salesforce Leads are unavailable. Check the native connection and try again.',
    });
  }
});
router.post('/glyph/salesforce/leads/preview', async (req, res) => {
  const input = PreviewSalesforceSequenceBody.strict().safeParse(req.body);
  if (!input.success) {
    res
      .status(400)
      .json({ error: 'Choose a Salesforce Lead and your saved sequence.' });
    return;
  }
  try {
    res.json(
      PreviewSalesforceSequenceResponse.parse(
        await previewSalesforceSequenceCopy(
          getAuth(req).userId!,
          input.data.sequenceId,
          input.data.organizationId,
          input.data.leadId,
        ),
      ),
    );
  } catch (error) {
    logSafeError(req.log, error, 'Salesforce copy preview unavailable');
    res
      .status(
        error instanceof SequenceError
          ? error.status
          : error instanceof SalesforceError
            ? 409
            : 503,
      )
      .json({
        error:
          error instanceof SequenceError
            ? error.message
            : 'Could not preview Salesforce copy. Check the selected Lead and connection; no email was scheduled.',
      });
  }
});
router.post('/glyph/salesforce/leads/enroll', async (req, res) => {
  const input = EnrollSalesforceLeadsBody.strict().safeParse(req.body);
  if (
    !input.success ||
    input.data.permissionConfirmed !== true ||
    new Set(input.data.leadIds).size !== input.data.leadIds.length
  ) {
    res.status(400).json({
      error:
        'Select 1–50 distinct Salesforce Leads and confirm permission to contact them.',
    });
    return;
  }
  try {
    res.json(
      EnrollSalesforceLeadsResponse.parse(
        await enrollSelectedSalesforceLeads(
          getAuth(req).userId!,
          input.data,
          getTrustedRequestOrigin(req)!,
        ),
      ),
    );
  } catch (error) {
    logEnrollmentRejection(req.log, error, 'salesforce_leads');
    res
      .status(
        error instanceof SequenceError
          ? error.status
          : error instanceof SalesforceError
            ? 409
            : 503,
      )
      .json({
        error:
          error instanceof SequenceError
            ? error.message
            : error instanceof SalesforceError
              ? `Salesforce selection could not be enrolled (${error.code}). Refresh the selection; no new contacts were committed.`
              : 'Could not verify enrollment. Refresh sequence history before retrying.',
      });
  }
});
router.use(fieldRouter);
router.use(reportRouter);
export default router;
