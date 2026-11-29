import { Router, type Request, type Response } from 'express';
import { getAuth } from '@clerk/express';
import {
  GetCompanyResearchParams,
  GetCompanyResearchResponse,
  RequestCompanyResearchBody,
  UpdateCompanyMonitoringBody,
} from '@workspace/api-zod';
import {
  readCompanyResearch,
  requestResearch,
  setCompanyMonitoring,
} from '../lib/company-research-store';
import { businessDomain } from '../lib/company-policy';
import { ResearchError } from '../lib/company-research-policy';

// Inherits glyphRouter's validated Clerk session, no-store and same-origin writes.
const router = Router();
async function handle(
  req: Request,
  res: Response,
  action: 'read' | 'refresh' | 'monitor',
) {
  const params = GetCompanyResearchParams.safeParse(req.params);
  const domain = params.success && businessDomain(params.data.domain);
  if (!domain) {
    res.status(400).json({ error: 'A valid company domain is required.' });
    return;
  }
  const ownerId = getAuth(req).userId!;
  try {
    if (action === 'refresh') {
      if (!RequestCompanyResearchBody.safeParse(req.body).success) {
        res.status(400).json({
          error: 'Confirm research and its usage charges before starting.',
        });
        return;
      }
      await requestResearch(ownerId, domain);
    }
    if (action === 'monitor') {
      const input = UpdateCompanyMonitoringBody.safeParse(req.body);
      if (!input.success) {
        res.status(400).json({ error: 'Choose whether to enable monitoring.' });
        return;
      }
      await setCompanyMonitoring(ownerId, domain, input.data.enabled);
    }
    const data = await readCompanyResearch(ownerId, domain);
    res
      .status(action === 'refresh' ? 202 : 200)
      .json(GetCompanyResearchResponse.parse(data));
  } catch (error) {
    if (!(error instanceof ResearchError)) throw error;
    if (error.status === 429) res.set('Retry-After', '900');
    res.status(error.status).json({ error: error.message });
  }
}
router.get(
  '/glyph/companies/:domain/research',
  async (req, res): Promise<void> => {
    await handle(req, res, 'read');
  },
);
router.post(
  '/glyph/companies/:domain/research',
  async (req, res): Promise<void> => {
    await handle(req, res, 'refresh');
  },
);
router.patch(
  '/glyph/companies/:domain/research/monitoring',
  async (req, res): Promise<void> => {
    await handle(req, res, 'monitor');
  },
);
export default router;
