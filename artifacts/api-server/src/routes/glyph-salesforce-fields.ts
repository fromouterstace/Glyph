import { Router, type Request, type Response } from 'express';
import { getAuth } from '@clerk/express';
import {
  ListSalesforceObjectsResponse,
  ListSalesforceFieldsQueryParams,
  ListSalesforceFieldsResponse,
  ListSalesforceRecordsQueryParams,
  ListSalesforceRecordsResponse,
  ReadSalesforceRecordFieldsBody,
  ReadSalesforceRecordFieldsResponse,
} from '@workspace/api-zod';
import { hasSalesforceAdminAccess } from '../lib/salesforce-access';
import {
  listSalesforceObjects,
  listSalesforceFields,
  listSalesforceRecords,
  readSalesforceRecordFields,
} from '../lib/salesforce-fields';
import { SalesforceError } from '../lib/salesforce-provider';
import { SALESFORCE_REDIRECT_MESSAGE } from '../lib/salesforce-error';
import { logSafeError } from '../lib/logger';

// Mounted inside glyph-salesforce's real-session, same-origin, no-store boundary.
const router = Router();
router.use('/glyph/salesforce', async (req, res, next) => {
  if (!(await hasSalesforceAdminAccess(getAuth(req).userId!))) {
    res.status(403).json({
      error:
        'Administrator access is required to read the shared Salesforce connection.',
    });
    return;
  }
  next();
});
async function respond(
  req: Request,
  res: Response,
  load: () => Promise<unknown>,
) {
  try {
    const data = await load();
    if (!(await hasSalesforceAdminAccess(getAuth(req).userId!))) {
      res.status(403).json({
        error: 'Salesforce administrator access changed. No data was inserted.',
      });
      return;
    }
    res.json(data);
  } catch (error) {
    logSafeError(req.log, error, 'Salesforce field read unavailable');
    res.status(error instanceof SalesforceError ? 409 : 503).json({
      error:
        error instanceof SalesforceError
          ? error.code === 'connection_redirected'
            ? SALESFORCE_REDIRECT_MESSAGE
            : `Salesforce fields are unavailable (${error.code}). Check record access and refresh the selection.`
          : 'Could not read Salesforce fields. No email was sent or scheduled.',
    });
  }
}
router.get('/glyph/salesforce/objects', async (req, res) => {
  await respond(req, res, async () =>
    ListSalesforceObjectsResponse.parse(await listSalesforceObjects()),
  );
});
router.get('/glyph/salesforce/fields', async (req, res) => {
  const input = ListSalesforceFieldsQueryParams.strict().safeParse(req.query);
  if (!input.success) {
    res.status(400).json({ error: 'Choose a valid Salesforce object.' });
    return;
  }
  await respond(req, res, async () =>
    ListSalesforceFieldsResponse.parse(
      await listSalesforceFields(input.data.objectName),
    ),
  );
});
router.get('/glyph/salesforce/records', async (req, res) => {
  const input = ListSalesforceRecordsQueryParams.strict().safeParse(req.query);
  if (!input.success) {
    res
      .status(400)
      .json({ error: 'Provide a valid Salesforce record search.' });
    return;
  }
  await respond(req, res, async () =>
    ListSalesforceRecordsResponse.parse(
      await listSalesforceRecords(
        input.data.objectName,
        input.data.search,
        input.data.after,
      ),
    ),
  );
});
router.post('/glyph/salesforce/record-fields', async (req, res) => {
  const input = ReadSalesforceRecordFieldsBody.strict().safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: 'Choose a Salesforce record and fields.' });
    return;
  }
  await respond(req, res, async () =>
    ReadSalesforceRecordFieldsResponse.parse(
      await readSalesforceRecordFields(input.data),
    ),
  );
});
export default router;
