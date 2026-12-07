import { Router, type Request, type Response } from 'express';
import { getAuth } from '@clerk/express';
import {
  CreateSequenceGroupBody,
  CreateSequenceGroupResponse,
  ListSequenceGroupsResponse,
  ListSequenceGroupCandidatesResponse,
  GetSequenceGroupParams,
  GetSequenceGroupResponse,
  ControlSequenceGroupBody,
  ControlSequenceGroupResponse,
  UpdateSequenceGroupBody,
  UpdateSequenceGroupResponse,
} from '@workspace/api-zod';
import { requireSequenceSession } from './glyph-sequences';
import { SequenceError } from '../lib/sequences';
import {
  listSequenceGroups,
  listSequenceGroupCandidates,
  saveSequenceGroup,
} from '../lib/sequence-groups';
import { sequenceGroupDetail } from '../lib/sequence-group-analytics';
import { controlSequenceGroup } from '../lib/sequence-cohort-control';

const router = Router();
router.use('/glyph/sequence-groups', requireSequenceSession);
function guarded(
  work: (req: Request, res: Response, ownerId: string) => Promise<void>,
) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      await work(req, res, getAuth(req).userId!);
    } catch (error) {
      if (!(error instanceof SequenceError)) throw error;
      res.status(error.status).json({ error: error.message });
    }
  };
}
router.get(
  '/glyph/sequence-groups',
  guarded(async (_req, res, ownerId) => {
    res.json(
      ListSequenceGroupsResponse.parse(await listSequenceGroups(ownerId)),
    );
  }),
);
router.get(
  '/glyph/sequence-groups/candidates',
  guarded(async (_req, res, ownerId) => {
    res.json(
      ListSequenceGroupCandidatesResponse.parse(
        await listSequenceGroupCandidates(ownerId),
      ),
    );
  }),
);
router.post(
  '/glyph/sequence-groups',
  guarded(async (req, res, ownerId) => {
    const body = CreateSequenceGroupBody.strict().safeParse(req.body);
    if (!body.success) {
      res.status(400).json({
        error:
          'Name the group and select 2–1000 different individual sequences.',
      });
      return;
    }
    res
      .status(201)
      .json(
        CreateSequenceGroupResponse.parse(
          await saveSequenceGroup(ownerId, body.data),
        ),
      );
  }),
);
router.get(
  '/glyph/sequence-groups/:id',
  guarded(async (req, res, ownerId) => {
    const params = GetSequenceGroupParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: 'Invalid tracking group ID.' });
      return;
    }
    res.json(
      GetSequenceGroupResponse.parse(
        await sequenceGroupDetail(ownerId, params.data.id),
      ),
    );
  }),
);
router.post(
  '/glyph/sequence-groups/:id/control',
  guarded(async (req, res, ownerId) => {
    const params = GetSequenceGroupParams.safeParse(req.params);
    const body = ControlSequenceGroupBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({
        error: 'Choose start or stop for this sequence group.',
      });
      return;
    }
    res.json(
      ControlSequenceGroupResponse.parse(
        await controlSequenceGroup(
          ownerId,
          params.data.id,
          body.data.action,
          body.data.revision,
        ),
      ),
    );
  }),
);
router.patch(
  '/glyph/sequence-groups/:id',
  guarded(async (req, res, ownerId) => {
    const params = GetSequenceGroupParams.safeParse(req.params);
    const body = UpdateSequenceGroupBody.strict().safeParse(req.body);
    if (
      !params.success ||
      !body.success ||
      (body.data.name === undefined && body.data.sequenceIds === undefined)
    ) {
      res.status(400).json({
        error: 'Provide a saved revision and a group name or selection.',
      });
      return;
    }
    res.json(
      UpdateSequenceGroupResponse.parse(
        await saveSequenceGroup(ownerId, body.data, params.data.id),
      ),
    );
  }),
);
export default router;
