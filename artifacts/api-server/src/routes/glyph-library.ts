import { Router } from 'express';
import { getAuth } from '@clerk/express';
import {
  ListLibraryDocumentsResponse,
  RequestLibraryUploadBody,
  RequestLibraryUploadResponse,
  CompleteLibraryUploadParams,
  CompleteLibraryUploadResponse,
  DownloadLibraryDocumentParams,
} from '@workspace/api-zod';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import {
  listLibrary,
  requestLibraryUpload,
  completeLibraryFile,
  downloadSharedLibraryFile,
} from '../lib/library';

const router = Router();
// Independent boundary: private documents do not require a connected Gmail account.
router.use('/glyph/library', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const { userId, sessionId } = getAuth(req);
  if (!userId || !sessionId) {
    res.status(401).json({ error: 'Sign in to access your library.' });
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
router.get('/glyph/library', async (req, res): Promise<void> => {
  const files = await listLibrary(getAuth(req).userId!, true);
  res.json(
    ListLibraryDocumentsResponse.parse(
      files.map((file) => ({
        ...file,
        category: file.category,
        createdAt: file.createdAt.toISOString(),
      })),
    ),
  );
});
router.post('/glyph/library', async (req, res): Promise<void> => {
  const body = RequestLibraryUploadBody.safeParse(req.body);
  if (!body.success) {
    res
      .status(400)
      .json({ error: 'Choose a category and a file up to 10 MiB.' });
    return;
  }
  const result = await requestLibraryUpload(getAuth(req).userId!, body.data);
  res.status(201).json(RequestLibraryUploadResponse.parse(result));
});
router.post('/glyph/library/:id/complete', async (req, res): Promise<void> => {
  const path = CompleteLibraryUploadParams.safeParse(req.params);
  if (!path.success) {
    res.status(400).json({ error: 'Invalid document.' });
    return;
  }
  res.json(
    CompleteLibraryUploadResponse.parse(
      await completeLibraryFile(getAuth(req).userId!, path.data.id),
    ),
  );
});
router.get('/glyph/library/:id/content', async (req, res): Promise<void> => {
  const path = DownloadLibraryDocumentParams.safeParse(req.params);
  if (!path.success) {
    res.status(400).json({ error: 'Invalid document.' });
    return;
  }
  const file = await downloadSharedLibraryFile(
    getAuth(req).userId!,
    path.data.id,
  );
  res
    .set({
      'Content-Type': 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
    })
    .send(file.content);
});
export default router;
