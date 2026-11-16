import { Router } from 'express';
import { z } from 'zod/v4';
import {
  GetExternalConnectionResponse,
  GetExternalSnapshotResponse,
} from '@workspace/api-zod';
import { authenticateReadAccess, readGrant } from '../lib/read-access';
import { externalSales } from '../lib/external-sales';

const router = Router();
const query = z
  .object({ offset: z.coerce.number().int().min(0).max(100000).default(0) })
  .strict();
// Separate from Clerk. Credentials accepted here cannot become sessions, and
// this router has no generic forwarding, arbitrary URL or mutation capability.
router.use('/glyph/external', async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') {
    res
      .set('Allow', 'GET')
      .status(405)
      .json({ error: 'Read-only access accepts GET only.' });
    return;
  }
  const grant = await authenticateReadAccess(req.get('authorization'));
  if (!grant) {
    res
      .status(401)
      .json({ error: 'A valid Glyph read-only credential is required.' });
    return;
  }
  if (!['/connection', '/snapshot'].includes(req.path)) {
    res.status(404).json({ error: 'Read-only endpoint not found.' });
    return;
  }
  const parsed = query.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Only a bounded offset is supported.' });
    return;
  }
  if (req.path === '/connection') {
    res.json(GetExternalConnectionResponse.parse(readGrant(grant)));
    return;
  }
  res.json(
    GetExternalSnapshotResponse.parse(
      await externalSales(grant.ownerId, parsed.data.offset),
    ),
  );
});
export default router;
