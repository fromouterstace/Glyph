import { Router, type Response } from 'express';
import { getAuth } from '@clerk/express';
import {
  GetSdrRunParams,
  ListSdrSkillsResponse,
  ListSdrRunsResponse,
  CreateSdrRunResponse,
  GetSdrRunResponse,
} from '@workspace/api-zod';
import {
  skillCatalog,
  skillRevision,
  skillSafetyNotice,
} from '../lib/anthropic-skills';
import { createSkillRun, listSkillRuns, readSkillRun } from '../lib/skill-runs';
import { SkillRunError } from '../lib/skill-run-policy';
import { ResearchError } from '../lib/company-research-policy';

// Mounted inside Glyph's authenticated, private-no-store, same-origin boundary.
const router = Router();
function fail(res: Response, error: unknown) {
  if (error instanceof SkillRunError || error instanceof ResearchError) {
    res.status(error.status).json({ error: error.message });
  } else {
    res.status(503).json({
      error: 'Skill-run storage is unavailable. No actions were performed.',
    });
  }
}
router.get('/glyph/sdr/skills', (_req, res): void => {
  res.json(
    ListSdrSkillsResponse.parse({
      skills: skillCatalog,
      revision: skillRevision,
      notice: skillSafetyNotice,
    }),
  );
});
router.get('/glyph/sdr/runs', async (req, res): Promise<void> => {
  try {
    res.json(
      ListSdrRunsResponse.parse(await listSkillRuns(getAuth(req).userId!)),
    );
  } catch (error) {
    fail(res, error);
  }
});
router.post('/glyph/sdr/runs', async (req, res): Promise<void> => {
  try {
    const result = await createSkillRun(getAuth(req).userId!, req.body);
    res.status(202).json(CreateSdrRunResponse.parse(result));
  } catch (error) {
    fail(res, error);
  }
});
router.get('/glyph/sdr/runs/:id', async (req, res): Promise<void> => {
  const parsed = GetSdrRunParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid run identifier.' });
    return;
  }
  try {
    res.json(
      GetSdrRunResponse.parse(
        await readSkillRun(getAuth(req).userId!, parsed.data.id),
      ),
    );
  } catch (error) {
    fail(res, error);
  }
});
export default router;
