import { Router } from 'express';
import { getAuth } from '@clerk/express';
import {
  ListSalesforceReportsQueryParams,
  ListSalesforceReportsResponse,
  GetSalesforceReportRecipientsQueryParams,
  GetSalesforceReportRecipientsResponse,
  EnrollSalesforceReportBody,
  EnrollSalesforceReportResponse,
} from '@workspace/api-zod';
import { hasSalesforceAdminAccess } from '../lib/salesforce-access';
import {
  listSalesforceReports,
  salesforceReportPage,
  enrollSalesforceReport,
} from '../lib/salesforce-reports';
import { reportIdPattern } from '../lib/salesforce-report-results';
import { SalesforceError } from '../lib/salesforce-provider';
import { SALESFORCE_REDIRECT_MESSAGE } from '../lib/salesforce-error';
import { SequenceError } from '../lib/sequences';
import { getTrustedRequestOrigin } from '../middlewares/clerkProxyMiddleware';
import { logSafeError } from '../lib/logger';
import { logEnrollmentRejection } from '../lib/sequence-enrollment-diagnostics';

// Mounted below glyph-salesforce's session and same-origin guards.
const router = Router();
router.use('/glyph/salesforce/reports', async (req, res, next) => {
  const { userId, sessionId } = getAuth(req);
  if (!userId || !sessionId) {
    res.status(401).json({ error: 'Sign in to use Salesforce reports.' });
    return;
  }
  if (!(await hasSalesforceAdminAccess(userId))) {
    res.status(403).json({
      error:
        'System administrator access is required for the shared Salesforce reports connection.',
    });
    return;
  }
  next();
});
const messages: Record<string, string> = {
  connection_redirected: SALESFORCE_REDIRECT_MESSAGE,
  report_requires_recipient_id:
    'Add a Lead ID or Contact ID detail column to this Salesforce report, then refresh. Email-only or summary rows cannot identify recipients safely.',
  report_requires_detail_rows:
    'Enable detail rows in this Salesforce report, then refresh.',
  report_details_unavailable:
    'This report is unavailable or unsupported. Use a tabular, summary, or matrix report with detail rows, not a joined report.',
  report_membership_changed:
    'The report recipients changed. Refresh the report and review your selection again.',
  recipient_not_in_report:
    'A selected recipient is no longer in this report. Refresh and review the selection.',
  report_page_changed:
    'The report page changed. Return to the first page and refresh.',
  selected_contact_ineligible:
    'A selected Contact opted out or has no usable name/email. Refresh and review the report.',
  selected_lead_ineligible:
    'A selected Lead was converted, opted out, or has no usable name/email. Refresh and review the report.',
  organization_changed:
    'The Salesforce organization changed. Reload reports and select again.',
  field_not_readable:
    'A required personalization or eligibility field is unavailable in Salesforce. Check field permissions and sequence copy.',
  access_denied:
    'Salesforce denied access. Check the connected account’s report and record permissions.',
  rate_limited:
    'Salesforce is rate-limiting report reads. Wait before trying again.',
};
router.get('/glyph/salesforce/reports', async (req, res) => {
  const input = ListSalesforceReportsQueryParams.strict().safeParse(req.query);
  if (!input.success) {
    res
      .status(400)
      .json({ error: 'Provide a valid report search and cursor.' });
    return;
  }
  try {
    res.json(
      ListSalesforceReportsResponse.parse(
        await listSalesforceReports(input.data.search, input.data.after),
      ),
    );
  } catch (error) {
    logSafeError(req.log, error, 'Salesforce reports unavailable');
    res.status(error instanceof SalesforceError ? 409 : 503).json({
      error:
        error instanceof SalesforceError
          ? (messages[error.code] ??
            'Salesforce reports could not be read safely. Try again.')
          : 'Salesforce reports are temporarily unavailable.',
    });
  }
});
router.get('/glyph/salesforce/reports/recipients', async (req, res) => {
  const input = GetSalesforceReportRecipientsQueryParams.strict().safeParse(
    req.query,
  );
  if (!input.success) {
    res
      .status(400)
      .json({ error: 'Provide a valid report, organization, page and limit.' });
    return;
  }
  try {
    res.json(
      GetSalesforceReportRecipientsResponse.parse(
        await salesforceReportPage(
          input.data.reportId,
          input.data.organizationId,
          input.data.offset,
          input.data.limit,
        ),
      ),
    );
  } catch (error) {
    logSafeError(req.log, error, 'Salesforce report recipients unavailable');
    res.status(error instanceof SalesforceError ? 409 : 503).json({
      error:
        error instanceof SalesforceError
          ? (messages[error.code] ??
            'Report recipients could not be read safely. Check report columns and permissions.')
          : 'Report recipients are temporarily unavailable.',
    });
  }
});
router.post('/glyph/salesforce/reports/:reportId/enroll', async (req, res) => {
  const input = EnrollSalesforceReportBody.strict().safeParse(req.body);
  if (!input.success || !reportIdPattern.test(String(req.params.reportId))) {
    res.status(400).json({
      error:
        'Choose 1–2,000 report recipients and confirm permission to email them.',
    });
    return;
  }
  try {
    res.json(
      EnrollSalesforceReportResponse.parse(
        await enrollSalesforceReport(
          getAuth(req).userId!,
          String(req.params.reportId),
          input.data,
          getTrustedRequestOrigin(req)!,
        ),
      ),
    );
  } catch (error) {
    logEnrollmentRejection(req.log, error, 'salesforce_report');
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
              ? (messages[error.code] ??
                'Report enrollment could not be verified. Refresh and review recipients; nothing was enrolled.')
              : 'Report enrollment is temporarily unavailable; nothing was enrolled.',
      });
  }
});
export default router;
