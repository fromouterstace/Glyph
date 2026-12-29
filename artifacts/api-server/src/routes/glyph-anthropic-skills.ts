import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { getAuth } from '@clerk/express';
import {
  GetAnthropicSkillRunParams,
  GetAnthropicSkillRunResponse,
  ListAnthropicSkillRunsResponse,
  ListAnthropicSkillsResponse,
  RunAnthropicSkillBody,
  RunAnthropicSkillResponse,
} from '@workspace/api-zod';
import {
  AnthropicSkillCatalogError,
  listAnthropicSkills,
} from '../lib/anthropic-skill-catalog';
import {
  getAnthropicSkillRun,
  AnthropicSkillRunError,
  listAnthropicSkillRuns,
} from '../lib/anthropic-skill-runs';
import { runAnthropicSkill } from '../lib/anthropic-skill-runner';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';

const router = Router();

function requireSkillSession(req: Request, res: Response, next: NextFunction) {
  res.set('Cache-Control', 'private, no-store');
  const auth = getAuth(req);
  if (!auth.userId || !auth.sessionId) {
    res.status(401).json({ error: 'Sign in to use Anthropic skills.' });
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

function serializeRun(run: Awaited<ReturnType<typeof getAnthropicSkillRun>>) {
  if (!run) return null;
  return {
    id: run.id,
    plugin: run.plugin,
    skillId: run.skillId,
    skillName: run.skillName,
    status: run.status,
    result: run.result,
    failureCode: run.failureCode,
    sourceCommit: run.sourceCommit,
    sourceFiles: run.sourceFiles,
    createdAt: run.createdAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    updatedAt: run.updatedAt.toISOString(),
  };
}

function sendError(error: unknown, res: Response) {
  if (error instanceof AnthropicSkillCatalogError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof AnthropicSkillRunError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  res.status(503).json({
    error:
      'The skill service is unavailable. No external action was performed.',
  });
}

router.use('/glyph/anthropic-skills', requireSkillSession);

router.get('/glyph/anthropic-skills', (_req, res) => {
  res.json(ListAnthropicSkillsResponse.parse(listAnthropicSkills()));
});

router.get('/glyph/anthropic-skills/runs', async (req, res) => {
  try {
    const runs = await listAnthropicSkillRuns(getAuth(req).userId!);
    res.json(
      ListAnthropicSkillRunsResponse.parse(
        runs.map((run) => serializeRun(run)),
      ),
    );
  } catch (error) {
    sendError(error, res);
  }
});

router.post('/glyph/anthropic-skills/runs', async (req, res) => {
  const parsed = RunAnthropicSkillBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error:
        'Choose a listed skill and provide up to 20,000 characters of text.',
    });
    return;
  }
  try {
    const run = await runAnthropicSkill(getAuth(req).userId!, parsed.data);
    res.status(202).json(RunAnthropicSkillResponse.parse(serializeRun(run)));
  } catch (error) {
    sendError(error, res);
  }
});

router.get('/glyph/anthropic-skills/runs/:runId', async (req, res) => {
  const params = GetAnthropicSkillRunParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: 'Invalid skill run ID.' });
    return;
  }
  try {
    const run = await getAnthropicSkillRun(
      getAuth(req).userId!,
      params.data.runId,
    );
    if (!run) {
      res.status(404).json({ error: 'Skill run not found.' });
      return;
    }
    res.json(GetAnthropicSkillRunResponse.parse(serializeRun(run)));
  } catch (error) {
    sendError(error, res);
  }
});

export default router;
