import { Router } from 'express';
import { getAuth } from '@clerk/express';
import {
  ListSalesforceCrmRecordsQueryParams,
  ListSalesforceCrmRecordsResponse,
  RequestSalesforceCrmSyncResponse,
} from '@workspace/api-zod';
import { hasSalesforceAdminAccess } from '../lib/salesforce-access';
import { listSalesforceCrmRecords } from '../lib/salesforce-crm-read';
import { queueCrmSync } from '../lib/salesforce-crm-store';

// Mounted INSIDE the CRM router, after its sign-in and same-origin boundaries.
const router = Router();
router.get('/', async (req, res): Promise<void> => {
  const query = ListSalesforceCrmRecordsQueryParams.strict().safeParse(
    req.query,
  );
  if (!query.success) {
    res.status(400).json({ error: 'Invalid Salesforce directory filters.' });
    return;
  }
  res.json(
    ListSalesforceCrmRecordsResponse.parse(
      await listSalesforceCrmRecords(getAuth(req).userId!, query.data),
    ),
  );
});
router.post('/sync', async (req, res): Promise<void> => {
  if (!(await hasSalesforceAdminAccess(getAuth(req).userId!))) {
    res.status(403).json({
      error:
        'Only a Glyph administrator may request a Salesforce source refresh.',
    });
    return;
  }
  res
    .status(202)
    .json(RequestSalesforceCrmSyncResponse.parse(await queueCrmSync()));
});
export default router;
