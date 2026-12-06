import { Router, type Request, type Response } from 'express';
import { getAuth } from '@clerk/express';
import {
  GetCompanyResearchParams,
  UpdateCompanyResearchSettingsBody,
  GetCompanyResearchSettingsResponse,
  UpdateCompanyResearchSettingsResponse,
} from '@workspace/api-zod';
import {
  companyResearchView,
  requestCompanyResearch,
} from '../lib/company-research';
import {
  configureResearch,
  researchSettings,
} from '../lib/company-research-discovery';
import { CompanyResearchError } from '../lib/company-research-policy';

const router = Router();
function operation(work: (req: Request) => Promise<unknown>) {
  return async (req: Request, res: Response): Promise<void> => {
    res.set('Cache-Control', 'private, no-store');
    try {
      res.json(await work(req));
    } catch (error) {
      if (error instanceof CompanyResearchError)
        res.status(error.status).json({ error: error.message });
      else
        res.status(503).json({
          error:
            'Company research is unavailable. No research completion was confirmed.',
        });
    }
  };
}
function companyId(req: Request) {
  const parsed = GetCompanyResearchParams.safeParse(req.params);
  if (!parsed.success)
    throw new CompanyResearchError('Invalid company identity.');
  return parsed.data.companyId.toLowerCase();
}
router.get(
  '/glyph/company-research/settings',
  operation(async (req) =>
    GetCompanyResearchSettingsResponse.parse(
      await researchSettings(getAuth(req).userId!),
    ),
  ),
);
router.patch(
  '/glyph/company-research/settings',
  operation(async (req) => {
    const parsed = UpdateCompanyResearchSettingsBody.safeParse(req.body);
    if (!parsed.success)
      throw new CompanyResearchError(
        'Choose whether to enable company research.',
      );
    return UpdateCompanyResearchSettingsResponse.parse(
      await configureResearch(getAuth(req).userId!, parsed.data.enabled),
    );
  }),
);
router.get(
  '/glyph/companies/:companyId/research',
  operation((req) => companyResearchView(getAuth(req).userId!, companyId(req))),
);
router.post(
  '/glyph/companies/:companyId/research',
  operation((req) =>
    requestCompanyResearch(getAuth(req).userId!, companyId(req)),
  ),
);
export default router;
