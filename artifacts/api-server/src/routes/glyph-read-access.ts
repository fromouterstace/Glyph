import { Router } from 'express';
import { getAuth } from '@clerk/express';
import {
  ListReadAccessResponse,
  CreateReadAccessBody,
  CreateReadAccessResponse,
  RevokeReadAccessParams,
  RevokeReadAccessResponse,
} from '@workspace/api-zod';
import {
  createReadAccess,
  listReadAccess,
  revokeReadAccess,
} from '../lib/read-access';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';

const router = Router();
router.use('/glyph/read-access', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const { userId, sessionId } = getAuth(req);
  if (!userId || !sessionId) {
    res.status(401).json({ error: 'Sign in to manage external access.' });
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
router.get('/glyph/read-access', async (req, res) => {
  res.json(
    ListReadAccessResponse.parse(await listReadAccess(getAuth(req).userId!)),
  );
});
router.post('/glyph/read-access', async (req, res) => {
  const body = CreateReadAccessBody.safeParse(req.body);
  if (!body.success || !body.data.label.trim()) {
    res.status(400).json({ error: 'Enter a connection label.' });
    return;
  }
  const result = await createReadAccess(
    getAuth(req).userId!,
    body.data.label.trim(),
  );
  if (!result) {
    res
      .status(409)
      .json({ error: 'Revoke an active credential before creating another.' });
    return;
  }
  res.status(201).json(CreateReadAccessResponse.parse(result));
});
router.post('/glyph/read-access/:id/revoke', async (req, res) => {
  const path = RevokeReadAccessParams.safeParse(req.params);
  if (!path.success) {
    res.status(404).json({ error: 'Connection not found.' });
    return;
  }
  const grant = await revokeReadAccess(getAuth(req).userId!, path.data.id);
  if (!grant) {
    res.status(404).json({ error: 'Connection not found.' });
    return;
  }
  res.json(RevokeReadAccessResponse.parse(grant));
});
export default router;
