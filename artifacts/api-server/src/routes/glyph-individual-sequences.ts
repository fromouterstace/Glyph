import { Router, type Request, type Response } from 'express';
import { getAuth } from '@clerk/express';
import { z } from 'zod';
import {
  ListIndividualSequencesQueryParams,
  ListIndividualSequencesResponse,
  GetIndividualSequenceResponse,
  EditIndividualSequenceResponse,
  ApproveIndividualSequenceResponse,
  ArchiveUnapprovedIndividualSequencesBody,
  ArchiveUnapprovedIndividualSequencesResponse,
  BulkScheduleIndividualSequencesBody,
  BulkScheduleIndividualSequencesResponse,
  BulkScheduleIndividualStepTwoBody,
  BulkScheduleIndividualStepTwoResponse,
  AppendSignatureToIndividualSequencesBody,
  AppendSignatureToIndividualSequencesResponse,
  ImportIndividualDraftsBody,
  ImportIndividualDraftsResponse,
} from '@workspace/api-zod';
import { archiveUnapprovedIndividualDrafts } from '../lib/individual-sequence-archive';
import { bulkScheduleIndividualDrafts } from '../lib/individual-sequence-bulk-schedule';
import { bulkScheduleIndividualStepTwo } from '../lib/individual-sequence-step-two-schedule';
import { appendSignatureToIndividualDrafts } from '../lib/individual-sequence-bulk-signature';
import { importIndividualDrafts } from '../lib/individual-sequence-import';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import {
  listIndividualDrafts,
  getIndividualDraft,
  editIndividualDraft,
  approveIndividualDraft,
} from '../lib/individual-sequence-review';
import { IndividualSequenceError } from '../lib/individual-sequence-policy';
import { SalesforceError } from '../lib/salesforce-provider';
import { SALESFORCE_REDIRECT_MESSAGE } from '../lib/salesforce-error';
import { PersonalizationError } from '../lib/sequence-personalization';
import { SequenceError } from '../lib/sequences';

const router = Router();
router.use('/glyph/individual-sequences', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const auth = getAuth(req);
  if (!auth.userId || !auth.sessionId) {
    res.status(401).json({ error: 'Sign in to review individual sequences.' });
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
function guarded(
  work: (req: Request, res: Response, ownerId: string) => Promise<void>,
) {
  return async (req: Request, res: Response) => {
    try {
      await work(req, res, getAuth(req).userId!);
    } catch (error) {
      if (
        error instanceof IndividualSequenceError ||
        error instanceof SequenceError
      ) {
        res.status(error.status).json({ error: error.message });
      } else if (
        error instanceof z.ZodError ||
        error instanceof PersonalizationError
      ) {
        res.status(400).json({
          error:
            'Provide valid copy, dates, times, and the current saved revision. Resolve any merge fields first.',
        });
      } else if (error instanceof SalesforceError) {
        res.status(409).json({
          error:
            error.code === 'connection_redirected'
              ? SALESFORCE_REDIRECT_MESSAGE
              : 'Salesforce Lead eligibility could not be verified. Check its email, opt-out status, organization and connection.',
        });
      } else throw error;
    }
  };
}
const id = (req: Request) => z.string().uuid().parse(req.params.id);
router.post(
  '/glyph/individual-sequences/import',
  guarded(async (req, res, ownerId) => {
    const input = ImportIndividualDraftsBody.parse(req.body);
    res.json(
      ImportIndividualDraftsResponse.parse(
        await importIndividualDrafts(ownerId, input),
      ),
    );
  }),
);
router.post(
  '/glyph/individual-sequences/bulk-schedule',
  guarded(async (req, res, ownerId) => {
    BulkScheduleIndividualSequencesBody.parse(req.body);
    res.json(
      BulkScheduleIndividualSequencesResponse.parse(
        await bulkScheduleIndividualDrafts(ownerId, req.body),
      ),
    );
  }),
);
router.post(
  '/glyph/individual-sequences/bulk-step-two-schedule',
  guarded(async (req, res, ownerId) => {
    BulkScheduleIndividualStepTwoBody.parse(req.body);
    res.json(
      BulkScheduleIndividualStepTwoResponse.parse(
        await bulkScheduleIndividualStepTwo(ownerId, req.body),
      ),
    );
  }),
);
router.post(
  '/glyph/individual-sequences/bulk-signature',
  guarded(async (req, res, ownerId) => {
    AppendSignatureToIndividualSequencesBody.parse(req.body);
    res.json(
      AppendSignatureToIndividualSequencesResponse.parse(
        await appendSignatureToIndividualDrafts(ownerId, req.body),
      ),
    );
  }),
);
router.post(
  '/glyph/individual-sequences/archive-unapproved',
  guarded(async (req, res, ownerId) => {
    ArchiveUnapprovedIndividualSequencesBody.parse(req.body);
    res.json(
      ArchiveUnapprovedIndividualSequencesResponse.parse(
        await archiveUnapprovedIndividualDrafts(ownerId),
      ),
    );
  }),
);
router.get(
  '/glyph/individual-sequences',
  guarded(async (req, res, ownerId) => {
    const query = ListIndividualSequencesQueryParams.parse(req.query);
    res.json(
      ListIndividualSequencesResponse.parse(
        await listIndividualDrafts(
          ownerId,
          query.status ?? 'pending_review',
          query.offset ?? 0,
        ),
      ),
    );
  }),
);
router.get(
  '/glyph/individual-sequences/:id',
  guarded(async (req, res, ownerId) => {
    res.json(
      GetIndividualSequenceResponse.parse(
        await getIndividualDraft(ownerId, id(req)),
      ),
    );
  }),
);
router.patch(
  '/glyph/individual-sequences/:id',
  guarded(async (req, res, ownerId) => {
    res.json(
      EditIndividualSequenceResponse.parse(
        await editIndividualDraft(ownerId, id(req), req.body),
      ),
    );
  }),
);
router.post(
  '/glyph/individual-sequences/:id/approve',
  guarded(async (req, res, ownerId) => {
    res.json(
      ApproveIndividualSequenceResponse.parse(
        await approveIndividualDraft(
          ownerId,
          id(req),
          req.body,
          req.get('origin') ?? '',
        ),
      ),
    );
  }),
);
export default router;
