import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from 'express';
import { getAuth } from '@clerk/express';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import {
  CreateSequenceBody,
  CreateSequenceResponse,
  GetSequenceParams,
  GetSequenceResponse,
  GetSequenceAnalyticsResponse,
  ListSequencesResponse,
  UpdateSequenceBody,
  UpdateSequenceResponse,
  EnrollSequenceContactsBody,
  EnrollSequenceContactsResponse,
  UpdateSequenceEnrollmentBody,
  UpdateSequenceEnrollmentResponse,
} from '@workspace/api-zod';
import {
  createSequence,
  listSequences,
  sequenceDetail,
  updateSequence,
  SequenceError,
} from '../lib/sequences';
import {
  enrollSequenceContacts,
  updateSequenceEnrollment,
} from '../lib/sequence-enrollment';
import { sequenceAnalytics } from '../lib/sequence-analytics';

const router = Router();
// Authoring and emergency pause/cancel must work even after Gmail disconnects.
export function requireSequenceSession(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  res.set('Cache-Control', 'private, no-store');
  const auth = getAuth(req);
  if (!auth.userId || !auth.sessionId) {
    res.status(401).json({ error: 'Sign in to manage your email sequences.' });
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
}
router.use('/glyph/sequences', requireSequenceSession);
router.use('/glyph/sequence-enrollments', requireSequenceSession);
const owner = (req: Request) => getAuth(req).userId!;
function guarded(work: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      await work(req, res);
    } catch (error) {
      if (!(error instanceof SequenceError)) throw error;
      res.status(error.status).json({ error: error.message });
    }
  };
}
router.get(
  '/glyph/sequences',
  guarded(async (req, res) => {
    res.json(
      ListSequencesResponse.parse(await listSequences(owner(req), true)),
    );
  }),
);
router.post(
  '/glyph/sequences',
  guarded(async (req, res) => {
    const body = CreateSequenceBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({
        error: 'Provide a name and 1–12 email steps with valid delays.',
      });
      return;
    }
    res
      .status(201)
      .json(
        CreateSequenceResponse.parse(
          await createSequence(owner(req), body.data),
        ),
      );
  }),
);
router.get(
  '/glyph/sequences/:id',
  guarded(async (req, res) => {
    const params = GetSequenceParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: 'Invalid sequence ID.' });
      return;
    }
    res.json(
      GetSequenceResponse.parse(
        await sequenceDetail(owner(req), params.data.id, true),
      ),
    );
  }),
);
router.get(
  '/glyph/sequences/:id/analytics',
  guarded(async (req, res) => {
    const params = GetSequenceParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: 'Invalid sequence ID.' });
      return;
    }
    res.json(
      GetSequenceAnalyticsResponse.parse(
        await sequenceAnalytics(owner(req), params.data.id),
      ),
    );
  }),
);
router.patch(
  '/glyph/sequences/:id',
  guarded(async (req, res) => {
    const body = UpdateSequenceBody.safeParse(req.body);
    if (!body.success || Object.keys(body.data).length === 0) {
      res.status(400).json({ error: 'Invalid sequence changes.' });
      return;
    }
    res.json(
      UpdateSequenceResponse.parse(
        await updateSequence(owner(req), String(req.params.id), body.data),
      ),
    );
  }),
);
router.post(
  '/glyph/sequences/:id/enroll',
  guarded(async (req, res) => {
    const body = EnrollSequenceContactsBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'Select 1–50 contacts.' });
      return;
    }
    res.json(
      EnrollSequenceContactsResponse.parse(
        await enrollSequenceContacts(
          owner(req),
          String(req.params.id),
          body.data.contactIds,
          req.get('origin') ?? '',
        ),
      ),
    );
  }),
);
router.patch(
  '/glyph/sequence-enrollments/:id',
  guarded(async (req, res) => {
    const body = UpdateSequenceEnrollmentBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'Choose active, paused or cancelled.' });
      return;
    }
    res.json(
      UpdateSequenceEnrollmentResponse.parse(
        await updateSequenceEnrollment(
          owner(req),
          String(req.params.id),
          body.data.status,
        ),
      ),
    );
  }),
);
export default router;
