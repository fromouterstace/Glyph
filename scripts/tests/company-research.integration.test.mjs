import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, afterAll, expect, test } from 'vitest';
import { serviceHarness, edge } from './helpers/service-harness.mjs';
import { fixtureId } from '../lib/database-fixture.mjs';
import { researchResult } from '../lib/company-research-fixture.mjs';
import { runCompanyResearchBatch } from '../../artifacts/api-server/src/lib/company-research-worker.ts';
import {
  configureResearch,
  discoverCompanyResearch,
  researchSettings,
} from '../../artifacts/api-server/src/lib/company-research-discovery.ts';
import {
  companyResearchView,
  requestCompanyResearch,
  listCompanyResearchJobs,
} from '../../artifacts/api-server/src/lib/company-research.ts';
import {
  claimCompanyResearch,
  completeCompanyResearch,
  failCompanyResearch,
} from '../../artifacts/api-server/src/lib/company-research-claims.ts';

let h;
const owner = 'research-owner',
  other = 'research-other';
beforeAll(async () => {
  h = await serviceHarness();
});
beforeEach(async () => {
  edge.now = new Date().getTime();
  await h.sql(
    'TRUNCATE glyph_company_research_settings,glyph_company_research_jobs,glyph_contacts,glyph_companies,glyph_salesforce_crm_records,glyph_salesforce_crm_sync CASCADE',
  );
});
afterAll(async () => {
  await h?.close();
});
async function contact(domain, who = owner) {
  await h.sql(
    "INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix) VALUES($1,$2,'Research','Fixture',$3,$4)",
    [fixtureId(), who, `person@${domain}`, domain],
  );
}
async function claimed(domain = 'company.example') {
  await contact(domain);
  await configureResearch(owner, true);
  await requestCompanyResearch(owner, domain);
  return claimCompanyResearch(owner, { claimId: randomUUID() });
}
const submission = (claim) => ({
  jobId: claim.job.id,
  claimId: claim.claimId,
  result: researchResult(),
});

test('first scan baselines existing companies, later scans queue new contact and Salesforce companies exactly once', async () => {
  await contact('old.example');
  await configureResearch(owner, true);
  const scans = await Promise.all([
    discoverCompanyResearch(owner),
    discoverCompanyResearch(owner),
  ]);
  expect(scans.every((scan) => scan.enabled && scan.discovered === 0)).toBe(
    true,
  );
  expect(scans.some((scan) => scan.baselineComplete && scan.scanComplete)).toBe(
    true,
  );
  expect((await listCompanyResearchJobs(owner, 0, 20)).jobs).toEqual([]);
  await contact('new.example', other);
  await h.sql(
    "INSERT INTO glyph_salesforce_crm_sync(object_type,organization_id) VALUES('Lead','research-org')",
  );
  await h.sql(
    `INSERT INTO glyph_salesforce_crm_records
    (organization_id,object_type,salesforce_id,name,email,company,company_name,company_key,company_domain,website,social_links,run_id)
    VALUES('research-org','Lead','sf-lead','Fixture Person','person@gmail.com','No Domain Company','No Domain Company',$1,NULL,'','[]','research-run')`,
    [`sf-${'a'.repeat(32)}`],
  );
  expect(await discoverCompanyResearch(owner)).toMatchObject({ discovered: 2 });
  expect(await discoverCompanyResearch(owner)).toMatchObject({ discovered: 0 });
  const list = await listCompanyResearchJobs(owner, 0, 20);
  expect(list.jobs.map((j) => j.companyId).sort()).toEqual([
    'new.example',
    `sf-${'a'.repeat(32)}`,
  ]);
  expect(JSON.stringify(list)).not.toContain('person@');
  expect(JSON.stringify(list)).not.toContain('claimId');
});
test('manual request is idempotent and cannot research arbitrary company IDs', async () => {
  await contact('company.example');
  await expect(
    requestCompanyResearch(owner, 'company.example'),
  ).rejects.toMatchObject({ status: 409 });
  await configureResearch(owner, true);
  await Promise.all([
    requestCompanyResearch(owner, 'company.example'),
    requestCompanyResearch(owner, 'company.example'),
  ]);
  expect((await listCompanyResearchJobs(owner, 0, 20)).jobs).toHaveLength(1);
  await expect(
    requestCompanyResearch(owner, 'nonexistent.example'),
  ).rejects.toMatchObject({ status: 404 });
});

test('new companies trigger research without any Frevana discovery call, with restart-safe deduplication', async () => {
  await contact('existing.example');
  expect(await configureResearch(owner, true)).toEqual({
    enabled: true,
    baselineComplete: true,
  });
  // Commit new company sources after enabling, before any discovery call.
  await contact('created.example');
  await contact('created.example', other);
  await h.sql(
    "INSERT INTO glyph_salesforce_crm_sync(object_type,organization_id) VALUES('Lead','auto-research-org')",
  );
  await h.sql(`INSERT INTO glyph_salesforce_crm_records
    (organization_id,object_type,salesforce_id,name,email,company,company_name,company_key,company_domain,website,social_links,run_id)
    VALUES('auto-research-org','Lead','auto-lead','Fixture Person','person@synced.example','Synced Company','Synced Company','synced.example','synced.example','','[]','auto-run')`);
  await runCompanyResearchBatch();
  const first = await listCompanyResearchJobs(owner, 0, 20);
  expect(first.jobs.map((j) => j.companyId).sort()).toEqual([
    'created.example',
    'synced.example',
  ]);
  expect(first.jobs.every((j) => j.status === 'pending')).toBe(true);
  // A restarted process starts its owner cursor over, without duplicate jobs.
  await runCompanyResearchBatch();
  expect(
    (await listCompanyResearchJobs(owner, 0, 20)).jobs.map((j) => j.id),
  ).toEqual(first.jobs.map((j) => j.id));
  expect((await listCompanyResearchJobs(other, 0, 20)).jobs).toEqual([]);
});

test('automatic detector respects disabled accounts and catches up when enabled again', async () => {
  await configureResearch(owner, true);
  await configureResearch(owner, false);
  await contact('while-disabled.example');
  await runCompanyResearchBatch();
  expect((await listCompanyResearchJobs(owner, 0, 20)).jobs).toEqual([]);
  await configureResearch(owner, true);
  await runCompanyResearchBatch();
  expect((await listCompanyResearchJobs(owner, 0, 20)).jobs).toMatchObject([
    { companyId: 'while-disabled.example', status: 'pending' },
  ]);
});
test('claims are owner-scoped, concurrent retries keep one lease, and new claims do not duplicate work', async () => {
  await contact('company.example');
  await configureResearch(owner, true);
  await requestCompanyResearch(owner, 'company.example');
  const claimId = randomUUID();
  const [first, repeat] = await Promise.all([
    claimCompanyResearch(owner, { claimId }),
    claimCompanyResearch(owner, { claimId }),
  ]);
  expect(first).toEqual(repeat);
  expect(first.job.attempts).toBe(1);
  expect(
    (await claimCompanyResearch(owner, { claimId: randomUUID() })).job,
  ).toBeNull();
  await configureResearch(other, true);
  expect(
    (await claimCompanyResearch(other, { claimId: randomUUID() })).job,
  ).toBeNull();
  await expect(
    completeCompanyResearch(other, submission(first)),
  ).rejects.toMatchObject({ status: 404 });
});
test('completion is retry-safe, shared findings exclude foreign queue metadata, and no company profile is changed', async () => {
  const claim = await claimed();
  const input = submission(claim);
  expect(await completeCompanyResearch(owner, input)).toMatchObject({
    ok: true,
    duplicate: false,
  });
  expect(await completeCompanyResearch(owner, input)).toMatchObject({
    ok: true,
    duplicate: true,
  });
  const view = await companyResearchView(other, 'company.example');
  expect(view.job).toBeNull();
  expect(JSON.parse(JSON.stringify(view.result))).toEqual(input.result);
  expect((await h.sql('SELECT * FROM glyph_companies')).rows).toHaveLength(0);
  expect(JSON.stringify(view)).not.toContain(claim.claimId);
  input.result.adPlatforms[0].ads[0].title = 'Changed';
  await expect(completeCompanyResearch(owner, input)).rejects.toMatchObject({
    status: 409,
  });
  await expect(
    requestCompanyResearch(owner, 'company.example'),
  ).rejects.toMatchObject({ status: 409 });
});
test('expired claims can be reclaimed but their stale submissions and failures cannot overwrite new work', async () => {
  const first = await claimed();
  await h.sql(
    "UPDATE glyph_company_research_jobs SET claim_expires_at=now()-interval '1 minute' WHERE id=$1",
    [first.job.id],
  );
  await expect(
    completeCompanyResearch(owner, submission(first)),
  ).rejects.toMatchObject({ status: 409 });
  const next = await claimCompanyResearch(owner, { claimId: randomUUID() });
  expect(next.job.id).toBe(first.job.id);
  expect(next.job.attempts).toBe(2);
  await expect(
    failCompanyResearch(owner, {
      jobId: first.job.id,
      claimId: first.claimId,
      failureCode: 'agent_error',
    }),
  ).rejects.toMatchObject({ status: 404 });
  expect(await completeCompanyResearch(owner, submission(next))).toMatchObject({
    ok: true,
  });
});
test('blocked checks are stored as unknown, never inferred to be no ads or negative technology detections', async () => {
  const claim = await claimed();
  const input = submission(claim);
  for (const platform of input.result.adPlatforms) {
    platform.status = 'unable_to_verify';
    platform.ads = [];
    delete platform.libraryUrl;
  }
  await completeCompanyResearch(owner, input);
  expect(
    (
      await companyResearchView(owner, 'company.example')
    ).result.adPlatforms.every((p) => p.status === 'unable_to_verify'),
  ).toBe(true);
});
test('disabled discovery and new claims stop, but an authorized in-flight claim can finish', async () => {
  const claim = await claimed();
  await configureResearch(owner, false);
  await contact('later.example');
  expect(await discoverCompanyResearch(owner)).toMatchObject({
    enabled: false,
    discovered: 0,
  });
  await expect(
    claimCompanyResearch(owner, { claimId: randomUUID() }),
  ).rejects.toMatchObject({ status: 409 });
  expect(await completeCompanyResearch(owner, submission(claim))).toMatchObject(
    { ok: true },
  );
});
test('failed claims require explicit retry, and exhausted expired attempts are held', async () => {
  const claim = await claimed();
  const failure = {
    jobId: claim.job.id,
    claimId: claim.claimId,
    failureCode: 'source_unavailable',
  };
  await expect(failCompanyResearch(other, failure)).rejects.toMatchObject({
    status: 404,
  });
  expect(await failCompanyResearch(owner, failure)).toEqual({ ok: true });
  expect(await failCompanyResearch(owner, failure)).toEqual({ ok: true });
  expect(
    (await claimCompanyResearch(owner, { claimId: randomUUID() })).job,
  ).toBeNull();
  await requestCompanyResearch(owner, 'company.example');
  const retry = await claimCompanyResearch(owner, { claimId: randomUUID() });
  expect(retry.job.attempts).toBe(1);
  await h.sql(
    "UPDATE glyph_company_research_jobs SET attempts=5,claim_expires_at=now()-interval '1 minute' WHERE id=$1",
    [claim.job.id],
  );
  expect(
    (await claimCompanyResearch(owner, { claimId: randomUUID() })).job,
  ).toBeNull();
  expect((await listCompanyResearchJobs(owner, 0, 20)).jobs[0]).toMatchObject({
    status: 'failed',
    failureCode: 'claim_expired',
  });
});
test('research HTTP endpoints enforce sign-in, same-origin writes, private settings, and response contracts', async () => {
  await contact('company.example');
  expect((await h.request('/companies/company.example/research')).status).toBe(
    401,
  );
  expect(
    (
      await h.request('/company-research/settings', {
        user: owner,
        method: 'PATCH',
        headers: { origin: 'https://evil.example' },
        body: { enabled: true },
      })
    ).status,
  ).toBe(403);
  const settings = await h.request('/company-research/settings', {
    user: owner,
    method: 'PATCH',
    body: { enabled: true },
  });
  expect(settings.status).toBe(200);
  expect(await settings.json()).toEqual({
    enabled: true,
    baselineComplete: true,
  });
  expect(await researchSettings(other)).toMatchObject({ enabled: false });
  const queued = await h.request('/companies/company.example/research', {
    user: owner,
    method: 'POST',
  });
  expect(queued.status).toBe(200);
  expect(queued.headers.get('cache-control')).toContain('no-store');
  expect(await queued.json()).toMatchObject({
    companyId: 'company.example',
    job: { status: 'pending' },
    result: null,
  });
  const otherView = await h.request('/companies/company.example/research', {
    user: other,
  });
  expect(await otherView.json()).toMatchObject({ job: null, result: null });
});
