import { Router } from 'express';
import { getAuth } from '@clerk/express';
import {
  ArchiveCompaniesBeforeBody,
  ArchiveCompaniesBeforeResponse,
  ArchiveCompanyParams,
  ArchiveCompanyResponse,
  ListCompaniesQueryParams,
  ListCompaniesResponse,
  GetCompanyParams,
  GetCompanyQueryParams,
  GetCompanyResponse,
  UpdateCompanyParams,
  UpdateCompanyBody,
  UpdateCompanyResponse,
} from '@workspace/api-zod';
import {
  archiveCompaniesBefore,
  archiveCompany,
  listCompanies,
  companyDetail,
  saveCompany,
} from '../lib/companies';
import { companyProfile } from '../lib/company-policy';
import companyResearchRouter from './glyph-company-research';

// Nested inside glyphRouter: authenticated, owner-derived, same-origin writes.
const router = Router();
router.use(companyResearchRouter);
router.get('/glyph/companies', async (req, res): Promise<void> => {
  const parsed = ListCompaniesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid company filters.' });
    return;
  }
  res.json(
    ListCompaniesResponse.parse(
      await listCompanies(
        getAuth(req).userId!,
        parsed.data.offset ?? 0,
        parsed.data.search,
        parsed.data.sort ?? 'name',
        true,
      ),
    ),
  );
});
router.post(
  '/glyph/companies/archive-before',
  async (req, res): Promise<void> => {
    const parsed = ArchiveCompaniesBeforeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid cutoff date.' });
      return;
    }
    const cutoff = new Date(parsed.data.before);
    if (Number.isNaN(cutoff.getTime())) {
      res.status(400).json({ error: 'Provide a valid cutoff date.' });
      return;
    }
    res.json(
      ArchiveCompaniesBeforeResponse.parse(
        await archiveCompaniesBefore(getAuth(req).userId!, cutoff),
      ),
    );
  },
);
router.get('/glyph/companies/:companyId', async (req, res): Promise<void> => {
  const path = GetCompanyParams.safeParse(req.params);
  const query = GetCompanyQueryParams.safeParse(req.query);
  if (!path.success || !query.success) {
    res.status(400).json({ error: 'Invalid company domain or pagination.' });
    return;
  }
  const result = await companyDetail(
    getAuth(req).userId!,
    path.data.companyId,
    query.data.offset ?? 0,
    true,
  );
  if (!result) {
    res.status(404).json({ error: 'Company not found.' });
    return;
  }
  res.json(GetCompanyResponse.parse(result));
});
router.patch('/glyph/companies/:companyId', async (req, res): Promise<void> => {
  const path = UpdateCompanyParams.safeParse(req.params);
  const body = UpdateCompanyBody.safeParse(req.body);
  if (!path.success || !body.success) {
    res
      .status(400)
      .json({ error: 'Enter a name, website and up to five social profiles.' });
    return;
  }
  let profile;
  try {
    profile = companyProfile(body.data);
  } catch {
    res.status(400).json({
      error:
        'Use a company name and public HTTPS links. Social links must be unique profiles on their selected platform.',
    });
    return;
  }
  const company = await saveCompany(
    getAuth(req).userId!,
    path.data.companyId,
    profile,
  );
  if (!company) {
    res.status(404).json({ error: 'Company not found.' });
    return;
  }
  res.json(UpdateCompanyResponse.parse(company));
});
router.post(
  '/glyph/companies/:companyId/archive',
  async (req, res): Promise<void> => {
    const path = ArchiveCompanyParams.safeParse(req.params);
    if (!path.success) {
      res.status(400).json({ error: 'Invalid company domain.' });
      return;
    }
    const result = await archiveCompany(
      getAuth(req).userId!,
      path.data.companyId,
    );
    if (!result) {
      res.status(404).json({ error: 'Company not found.' });
      return;
    }
    res.json(ArchiveCompanyResponse.parse(result));
  },
);
export default router;
