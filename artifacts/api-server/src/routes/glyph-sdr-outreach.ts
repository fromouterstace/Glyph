import { Router, type Request, type Response } from 'express';
import { getAuth } from '@clerk/express';
import {
  GetSdrDraftParams,
  ListSdrDraftsQueryParams,
} from '@workspace/api-zod';
import {
  readSdrAutomation,
  updateSdrAutomation,
} from '../lib/sdr-automation-store';
import {
  listSdrDrafts,
  readSdrDraft,
  updateSdrDraft,
} from '../lib/sdr-draft-store';
import { retrySdrDraft } from '../lib/sdr-draft-generation';
import { previewSdrDraft } from '../lib/sdr-draft-preview';
import { approveSdrDraft, enrollSdrDraft } from '../lib/sdr-draft-approval';
import { SdrOutreachError } from '../lib/sdr-outreach-policy';
import { ResearchError } from '../lib/company-research-policy';
import { SequenceError } from '../lib/sequences';

// Mounted only inside Glyph's authenticated/private/same-origin boundary.
const router = Router();
function owner(req: Request) {
  const id = getAuth(req).userId;
  if (!id)
    throw new SdrOutreachError(
      401,
      'Sign in to use your private outreach drafts.',
    );
  return id;
}
function identity(req: Request) {
  const parsed = GetSdrDraftParams.safeParse(req.params);
  if (!parsed.success)
    throw new SdrOutreachError(400, 'A valid draft ID is required.');
  return { ownerId: owner(req), id: parsed.data.id };
}
function fail(res: Response, error: unknown) {
  if (
    error instanceof SdrOutreachError ||
    error instanceof ResearchError ||
    error instanceof SequenceError
  )
    res.status(error.status).json({ error: error.message });
  else
    res.status(503).json({
      error:
        'The SDR request could not be completed. Refresh its status before retrying; no automatic retry was started.',
    });
}

router.get('/glyph/sdr/automation', async (req, res): Promise<void> => {
  try {
    res.json(await readSdrAutomation(owner(req)));
  } catch (error) {
    fail(res, error);
  }
});
router.patch('/glyph/sdr/automation', async (req, res): Promise<void> => {
  try {
    res.json(await updateSdrAutomation(owner(req), req.body));
  } catch (error) {
    fail(res, error);
  }
});
router.get('/glyph/sdr/drafts', async (req, res): Promise<void> => {
  try {
    const query = ListSdrDraftsQueryParams.safeParse(req.query);
    if (!query.success)
      throw new SdrOutreachError(400, 'A valid domain filter is required.');
    res.json(await listSdrDrafts(owner(req), query.data.domain));
  } catch (error) {
    fail(res, error);
  }
});
router.get('/glyph/sdr/drafts/:id', async (req, res): Promise<void> => {
  try {
    const { ownerId, id } = identity(req);
    res.json(await readSdrDraft(ownerId, id));
  } catch (error) {
    fail(res, error);
  }
});
router.patch('/glyph/sdr/drafts/:id', async (req, res): Promise<void> => {
  try {
    const { ownerId, id } = identity(req);
    res.json(await updateSdrDraft(ownerId, id, req.body));
  } catch (error) {
    fail(res, error);
  }
});
router.post('/glyph/sdr/drafts/:id/retry', async (req, res): Promise<void> => {
  try {
    const { ownerId, id } = identity(req);
    res.status(202).json(await retrySdrDraft(ownerId, id, req.body));
  } catch (error) {
    fail(res, error);
  }
});
router.post(
  '/glyph/sdr/drafts/:id/preview',
  async (req, res): Promise<void> => {
    try {
      const { ownerId, id } = identity(req);
      res.json(await previewSdrDraft(ownerId, id, req.body));
    } catch (error) {
      fail(res, error);
    }
  },
);
router.post(
  '/glyph/sdr/drafts/:id/approve',
  async (req, res): Promise<void> => {
    try {
      const { ownerId, id } = identity(req);
      res.json(await approveSdrDraft(ownerId, id, req.body));
    } catch (error) {
      fail(res, error);
    }
  },
);
router.post('/glyph/sdr/drafts/:id/enroll', async (req, res): Promise<void> => {
  try {
    const { ownerId, id } = identity(req);
    res.json(
      await enrollSdrDraft(ownerId, id, req.body, req.get('origin') ?? ''),
    );
  } catch (error) {
    fail(res, error);
  }
});
export default router;
