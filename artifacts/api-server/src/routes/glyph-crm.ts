import { Router } from 'express';
import { getAuth } from '@clerk/express';
import {
  ListCrmRecordsQueryParams,
  ListCrmRecordsResponse,
  UpdateCrmRecordParams,
  UpdateCrmRecordBody,
  UpdateCrmRecordResponse,
} from '@workspace/api-zod';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import { listCrmRecords, updateCrmRecord } from '../lib/crm';

const router = Router();
// CRM authoring is local data management, not authorization to access Gmail.
router.use('/glyph/crm', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const auth = getAuth(req);
  if (!auth.userId || !auth.sessionId) {
    res
      .status(401)
      .json({ error: 'Sign in to manage leads and opportunities.' });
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
  next();
});
router.get('/glyph/crm', async (req, res): Promise<void> => {
  const query = ListCrmRecordsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: 'Invalid CRM filters.' });
    return;
  }
  res.json(
    ListCrmRecordsResponse.parse(
      await listCrmRecords(getAuth(req).userId!, query.data),
    ),
  );
});
router.patch('/glyph/crm/:contactId', async (req, res): Promise<void> => {
  const path = UpdateCrmRecordParams.safeParse(req.params);
  const body = UpdateCrmRecordBody.strict().safeParse(req.body);
  if (
    !path.success ||
    !body.success ||
    (body.data.stage === 'Closed Opportunity') !==
      (body.data.closedOutcome !== null)
  ) {
    res.status(400).json({
      error:
        'Select a valid stage. Closed Opportunity requires Lost or Won; other stages have no closed outcome.',
    });
    return;
  }
  const result = await updateCrmRecord(
    getAuth(req).userId!,
    path.data.contactId,
    body.data,
  );
  if (!result) {
    res.status(404).json({ error: 'Contact not found.' });
    return;
  }
  res.json(UpdateCrmRecordResponse.parse(result));
});
export default router;
