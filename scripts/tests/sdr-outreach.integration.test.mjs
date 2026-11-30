import { beforeAll, afterAll, beforeEach, expect, test, vi } from 'vitest';
import {
  serviceHarness,
  edge,
  json,
  defaultProvider,
} from './helpers/service-harness.mjs';
import {
  contact,
  draft,
  steps,
  offering,
  pageText,
  request,
  preview,
  approve,
  prepareEnrollment,
} from './helpers/sdr-fixtures.mjs';
import { modelText, nativePages } from './helpers/research-provider.mjs';
import { installSdrSendProvider } from './helpers/sdr-worker-provider.mjs';
import { fixtureId } from '../lib/database-fixture.mjs';

const ai = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: ai.create };
  },
}));
let h;
beforeAll(async () => {
  vi.stubEnv('AI_INTEGRATIONS_ANTHROPIC_API_KEY', 'test-not-a-credential');
  vi.stubEnv(
    'AI_INTEGRATIONS_ANTHROPIC_BASE_URL',
    'https://ai.example.invalid',
  );
  vi.stubEnv('SESSION_SECRET', 'isolated-sdr-test-not-a-live-secret');
  h = await serviceHarness();
  vi.spyOn(Date, 'now').mockRestore();
});
afterAll(async () => {
  await h?.close();
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  vi.spyOn(Date, 'now').mockRestore();
  edge.now = Date.now();
  await h.sql(`TRUNCATE glyph_sdr_drafts,glyph_sdr_discoveries,glyph_sdr_automation,
    glyph_company_research,glyph_company_monitoring,glyph_sequences,
    glyph_contacts,glyph_companies,glyph_salesforce_crm_records,glyph_salesforce_crm_sync CASCADE`);
  ai.create.mockReset();
  edge.proxy.mockImplementation(defaultProvider);
});
async function enable(owner) {
  const response = await request(h, owner, 'automation', 'PATCH', {
    enabled: true,
    offering,
    confirmed: true,
  });
  expect(response.status).toBe(200);
  return response.json();
}

test('protects private review and automation with session, same-origin and owner boundaries', async () => {
  const owner = h.identity(),
    other = h.identity(),
    d = await draft(h, owner);
  expect((await request(h, null, 'automation')).status).toBe(401);
  expect((await request(h, other, `drafts/${d.id}`)).status).toBe(404);
  expect(await (await request(h, other, 'drafts')).json()).toEqual([]);
  for (const suffix of ['preview', 'approve', 'enroll', 'retry'])
    expect(
      (
        await request(h, other, `drafts/${d.id}/${suffix}`, 'POST', {
          revision: 1,
          confirmed: true,
          previewToken: 'a'.repeat(64),
        })
      ).status,
    ).not.toBe(200);
  const cross = await h.request('/sdr/automation', {
    user: owner,
    method: 'PATCH',
    body: { enabled: true, offering, confirmed: true },
    headers: { origin: 'https://evil.example' },
  });
  expect(cross.status).toBe(403);
});
test('requires explicit owner consent and baselines existing companies without paid backfill', async () => {
  const owner = h.identity(),
    other = h.identity();
  await contact(h, owner, 'old@existing.com');
  expect(
    (
      await request(h, owner, 'automation', 'PATCH', {
        enabled: true,
        offering,
        confirmed: false,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await request(h, owner, 'automation', 'PATCH', {
        enabled: true,
        offering: 'short',
        confirmed: true,
      })
    ).status,
  ).toBe(400);
  const enabled = await enable(owner);
  expect(enabled.baselineAt).toBeTruthy();
  expect((await (await request(h, other, 'automation')).json()).enabled).toBe(
    false,
  );
  const { discoverNewCompanies } =
    await import('../../artifacts/api-server/src/lib/sdr-automation-discovery');
  await discoverNewCompanies();
  expect(
    (await h.sql('SELECT count(*)::int n FROM glyph_company_research')).rows[0]
      .n,
  ).toBe(0);
  expect(edge.proxy).not.toHaveBeenCalled();
});
test('discovers profile and contact-derived domains once across imports, refreshes and worker restarts', async () => {
  const owner = h.identity();
  await enable(owner);
  await h.sql(
    "INSERT INTO glyph_companies(owner_id,domain,name) VALUES($1,'profile.com','Profile')",
    [owner],
  );
  await contact(h, owner, 'one@imported.com');
  await contact(h, owner, 'two@imported.com');
  await contact(h, h.identity(), 'foreign@foreign.com');
  const { discoverNewCompanies } =
    await import('../../artifacts/api-server/src/lib/sdr-automation-discovery');
  await discoverNewCompanies();
  await h.sql(
    "UPDATE glyph_sdr_automation SET next_at=now()-interval '1 minute'",
  );
  await Promise.all([discoverNewCompanies(), discoverNewCompanies()]);
  const jobs = (
    await h.sql(
      'SELECT domain,automation FROM glyph_company_research ORDER BY domain',
    )
  ).rows;
  expect(jobs).toEqual([
    { domain: 'imported.com', automation: true },
    { domain: 'profile.com', automation: true },
  ]);
  expect(edge.proxy).not.toHaveBeenCalled();
});
test('pauses queued automatic work and excludes companies added while paused on re-enable', async () => {
  const owner = h.identity();
  await enable(owner);
  await contact(h, owner, 'future@future.com');
  const { discoverNewCompanies } =
    await import('../../artifacts/api-server/src/lib/sdr-automation-discovery');
  const { claimCompanyResearch } =
    await import('../../artifacts/api-server/src/lib/company-research-worker');
  await discoverNewCompanies();
  expect(
    (
      await request(h, owner, 'automation', 'PATCH', {
        enabled: false,
        offering,
        confirmed: false,
      })
    ).status,
  ).toBe(200);
  expect(await claimCompanyResearch()).toBeNull();
  await contact(h, owner, 'paused@paused.com');
  await enable(owner);
  await discoverNewCompanies();
  expect(
    (await h.sql('SELECT domain FROM glyph_company_research')).rows,
  ).toEqual([{ domain: 'future.com' }]);
  expect((await claimCompanyResearch()).domain).toBe('future.com');
});
test('retains overflow discovery with quota backoff instead of an unbounded paid queue', async () => {
  const owner = h.identity();
  await enable(owner);
  for (let i = 0; i < 11; i++)
    await contact(h, owner, `person@company${i}.com`);
  const { discoverNewCompanies } =
    await import('../../artifacts/api-server/src/lib/sdr-automation-discovery');
  await discoverNewCompanies();
  await h.sql(
    "UPDATE glyph_sdr_automation SET next_at=now()-interval '1 minute'",
  );
  await discoverNewCompanies();
  expect(
    (await h.sql('SELECT count(*)::int n FROM glyph_company_research')).rows[0]
      .n,
  ).toBe(10);
  expect(
    (
      await h.sql(
        "SELECT count(*)::int n FROM glyph_sdr_discoveries WHERE state='pending' AND next_at>now()",
      )
    ).rows[0].n,
  ).toBe(1);
});
test('generates three saved evidence-linked emails using routed pinned skills without enrolling', async () => {
  const owner = h.identity();
  await enable(owner);
  const d = await draft(h, owner, { status: 'queued' });
  const { skillRevision, skillCatalog } =
    await import('../../artifacts/api-server/src/lib/anthropic-skills');
  const skill = skillCatalog.find((s) => s.id === 'sales:draft-outreach');
  expect(skill).toBeTruthy();
  ai.create
    .mockResolvedValueOnce(modelText({ skillIds: [skill.id] }))
    .mockResolvedValueOnce(
      modelText({
        status: 'draft',
        reason: 'Grounded in public announcement.',
        emails: steps(),
        evidenceIds: ['e1'],
      }),
    );
  const { runSdrDraftBatch } =
    await import('../../artifacts/api-server/src/lib/sdr-draft-worker');
  await runSdrDraftBatch();
  const saved = await (await request(h, owner, `drafts/${d.id}`)).json();
  expect(saved).toMatchObject({
    status: 'draft',
    skillRevision,
    skillIds: [skill.id],
    approvedAt: null,
    sequenceId: null,
  });
  expect(saved.steps).toHaveLength(3);
  expect(saved.sources[0]).toMatchObject({
    url: 'https://company.com/news',
    verification: 'page_verified',
  });
  expect(
    (await h.sql('SELECT count(*)::int n FROM glyph_sequence_enrollments'))
      .rows[0].n,
  ).toBe(0);
  for (const [params] of ai.create.mock.calls) {
    expect(params.tools).toBeUndefined();
    expect(JSON.stringify(params)).not.toContain('alex@');
  }
});
test('refuses ready drafts from missing evidence without paid generation', async () => {
  const owner = h.identity(),
    d = await draft(h, owner, { status: 'queued', evidence: false });
  const { runSdrDraftBatch } =
    await import('../../artifacts/api-server/src/lib/sdr-draft-worker');
  await runSdrDraftBatch();
  expect(
    (await (await request(h, owner, `drafts/${d.id}`)).json()).status,
  ).toBe('insufficient');
  expect(ai.create).not.toHaveBeenCalled();
  expect((await preview(h, d)).status).toBe(409);
});

test('new-company discovery completes research and a private three-email draft without starving drafting', async () => {
  const owner = h.identity();
  await enable(owner);
  await contact(h, owner);
  edge.proxy.mockResolvedValue(json({ organization: null }));
  ai.create
    .mockResolvedValueOnce(
      nativePages([['https://company.com/news', pageText]]),
    )
    .mockResolvedValueOnce(modelText({ signals: [] }))
    .mockResolvedValueOnce(modelText({ skillIds: ['sales:draft-outreach'] }))
    .mockResolvedValueOnce(
      modelText({
        status: 'draft',
        reason: 'Public context',
        emails: steps(),
        evidenceIds: ['e1'],
      }),
    );
  const { runCompanyResearchBatch } =
    await import('../../artifacts/api-server/src/lib/company-research-worker');
  await runCompanyResearchBatch();
  const saved = await (await request(h, owner, 'drafts')).json();
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({
    status: 'draft',
    approvedAt: null,
    sequenceId: null,
  });
  expect(saved[0].steps).toHaveLength(3);
  expect(ai.create).toHaveBeenCalledTimes(4);
  expect(
    (await h.sql('SELECT count(*)::int n FROM glyph_sequence_enrollments'))
      .rows[0].n,
  ).toBe(0);
});

test('ordinary periodic monitoring does not authorize extra paid email drafting', async () => {
  const owner = h.identity();
  await contact(h, owner);
  await enable(owner);
  await h.sql(
    "INSERT INTO glyph_company_monitoring(owner_id,domain,enabled,next_at) VALUES($1,'company.com',true,now())",
    [owner],
  );
  edge.proxy.mockResolvedValue(json({ organization: null }));
  ai.create
    .mockResolvedValueOnce(
      nativePages([['https://company.com/news', pageText]]),
    )
    .mockResolvedValueOnce(modelText({ signals: [] }));
  const { runCompanyResearchBatch } =
    await import('../../artifacts/api-server/src/lib/company-research-worker');
  await runCompanyResearchBatch();
  expect(ai.create).toHaveBeenCalledTimes(2);
  expect(await (await request(h, owner, 'drafts')).json()).toEqual([]);
});

test('discovery reuses completed research rather than duplicating paid collection', async () => {
  const owner = h.identity();
  await enable(owner);
  const d = await draft(h, owner);
  await h.sql('DELETE FROM glyph_sdr_drafts WHERE id=$1', [d.id]);
  const { discoverNewCompanies } =
    await import('../../artifacts/api-server/src/lib/sdr-automation-discovery');
  await discoverNewCompanies();
  const rows = await (await request(h, owner, 'drafts')).json();
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe('queued');
  expect(
    (await h.sql('SELECT count(*)::int n FROM glyph_company_research')).rows[0]
      .n,
  ).toBe(1);
  expect(ai.create).not.toHaveBeenCalled();
});

test('twenty-request drafting budget rejects retry without mutating its revision', async () => {
  const owner = h.identity();
  await enable(owner);
  const d = await draft(h, owner, { status: 'insufficient' });
  await h.sql(
    'UPDATE glyph_sdr_automation SET generation_day=$1,generation_requests=20 WHERE owner_id=$2',
    [new Date().toISOString().slice(0, 10), owner],
  );
  expect(
    (
      await request(h, owner, `drafts/${d.id}/retry`, 'POST', {
        revision: 1,
        confirmed: true,
      })
    ).status,
  ).toBe(429);
  expect(
    await (await request(h, owner, `drafts/${d.id}`)).json(),
  ).toMatchObject({ revision: 1, status: 'insufficient' });
  expect(ai.create).not.toHaveBeenCalled();
});

test('accepts two hundred approved recipients and rejects the two-hundred-first', async () => {
  const owner = h.identity(),
    ids = Array.from({ length: 201 }, () => fixtureId());
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
    SELECT id,$2,'Boundary','Fixture',id||'@company.com','company.com'
    FROM jsonb_array_elements_text($1::jsonb) AS fixture(id)`,
    [JSON.stringify(ids), owner],
  );
  const d = await draft(h, owner, { recipientIds: ids.slice(0, 200) });
  expect(
    (
      await request(h, owner, `drafts/${d.id}`, 'PATCH', {
        revision: 1,
        steps: steps(),
        recipientIds: ids,
      })
    ).status,
  ).toBe(400);
  expect((await approve(h, d)).status).toBe(200);
  const response = await request(h, owner, `drafts/${d.id}/enroll`, 'POST', {
    revision: 1,
    confirmed: true,
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ enrolled: 200, skipped: 0 });
});

test('racing a save with approval never approves changed copy under the old preview', async () => {
  const d = await draft(h, h.identity()),
    p = await (await preview(h, d)).json();
  const changed = steps();
  changed[0].body = 'Changed copy requiring a new preview.';
  const responses = await Promise.all([
    request(h, d.owner, `drafts/${d.id}`, 'PATCH', {
      revision: 1,
      steps: changed,
      recipientIds: d.recipientIds,
    }),
    request(h, d.owner, `drafts/${d.id}/approve`, 'POST', {
      revision: 1,
      previewToken: p.previewToken,
      confirmed: true,
    }),
  ]);
  for (const response of responses)
    expect([200, 409]).toContain(response.status);
  const row = await (await request(h, d.owner, `drafts/${d.id}`)).json();
  if (row.status === 'approved')
    expect(row).toMatchObject({ revision: 1, steps: steps() });
  else
    expect(row).toMatchObject({
      revision: 2,
      status: 'draft',
      steps: changed,
      approvedAt: null,
    });
});

test('approved SDR enrollment sends three tracked messages in one recipient thread through the ordinary worker', async () => {
  const d = await draft(h, h.identity()),
    copy = steps();
  copy[0].body += ' https://company.com/news';
  await h.sql('UPDATE glyph_sdr_drafts SET steps=$1 WHERE id=$2', [
    JSON.stringify(copy),
    d.id,
  ]);
  expect((await approve(h, d)).status).toBe(200);
  const enrolled = await request(h, d.owner, `drafts/${d.id}/enroll`, 'POST', {
    revision: 1,
    confirmed: true,
  });
  expect(enrolled.status).toBe(200);
  const sent = installSdrSendProvider();
  vi.spyOn(Date, 'now').mockImplementation(() => edge.now);
  const { runSequenceBatch } =
    await import('../../artifacts/api-server/src/lib/sequence-worker');
  for (let step = 0; step < 3; step++) {
    edge.now += 80 * 3_600_000;
    await h.sql(
      'UPDATE glyph_sequence_enrollments SET next_at=$1 WHERE owner_id=$2',
      [new Date(edge.now - 1000), d.owner],
    );
    await runSequenceBatch();
  }
  expect(sent).toHaveLength(3);
  expect(sent[0].bodies).toContain('.gif');
  expect(sent.slice(1).map((item) => item.payload.threadId)).toEqual([
    'thread-sequence-sent-1',
    'thread-sequence-sent-1',
  ]);
  expect(
    (
      await h.sql(
        'SELECT status FROM glyph_sequence_enrollments WHERE owner_id=$1',
        [d.owner],
      )
    ).rows[0].status,
  ).toBe('completed');
  expect(
    (
      await h.sql(
        'SELECT count(*)::int n FROM glyph_links WHERE message_id IN (SELECT id FROM glyph_messages WHERE owner_id=$1)',
        [d.owner],
      )
    ).rows[0].n,
  ).toBeGreaterThan(0);
});

test.each(['approval', 'copy', 'optout'])(
  'worker stops before submission when SDR %s safety is invalid',
  async (kind) => {
    const d = await draft(h, h.identity()),
      prepared = await prepareEnrollment(h, d);
    await prepared.enroll();
    if (kind === 'approval')
      await h.sql(
        'UPDATE glyph_sdr_drafts SET approval_hash=NULL WHERE id=$1',
        [d.id],
      );
    if (kind === 'copy')
      await h.sql(
        `UPDATE glyph_sequence_enrollments SET steps=jsonb_set(steps,'{0,body}','"Unapproved copy"') WHERE owner_id=$1`,
        [d.owner],
      );
    if (kind === 'optout')
      await h.sql(`INSERT INTO glyph_salesforce_crm_sync(object_type,organization_id) VALUES('Lead','org-fixture');
    INSERT INTO glyph_salesforce_crm_records(organization_id,object_type,salesforce_id,name,email,opted_out,run_id)
    VALUES('org-fixture','Lead','00Q000000000001AAA','Alex','alex@company.com',true,'run-fixture')`);
    const sent = installSdrSendProvider();
    await h.sql(
      "UPDATE glyph_sequence_enrollments SET next_at=now()-interval '1 second' WHERE owner_id=$1",
      [d.owner],
    );
    const { runSequenceBatch } =
      await import('../../artifacts/api-server/src/lib/sequence-worker');
    await runSequenceBatch();
    expect(sent).toHaveLength(0);
    expect(
      (
        await h.sql(
          'SELECT status,next_step FROM glyph_sequence_enrollments WHERE owner_id=$1',
          [d.owner],
        )
      ).rows[0],
    ).toMatchObject({ status: 'paused', next_step: 0 });
  },
);
test('fences reclaimed draft leases so stale workers cannot overwrite the current result', async () => {
  const owner = h.identity();
  await draft(h, owner, { status: 'queued' });
  const { claimSdrDraft, finishSdrDraft } =
    await import('../../artifacts/api-server/src/lib/sdr-draft-worker');
  const first = await claimSdrDraft();
  expect(first).toBeTruthy();
  expect(await claimSdrDraft()).toBeNull();
  await h.sql(
    "UPDATE glyph_sdr_drafts SET lease_until=now()-interval '1 minute'",
  );
  const second = await claimSdrDraft();
  expect(second.leaseToken).not.toBe(first.leaseToken);
  await finishSdrDraft(first, null);
  expect(
    (await h.sql('SELECT status FROM glyph_sdr_drafts')).rows[0].status,
  ).toBe('running');
  await finishSdrDraft(second, {
    status: 'insufficient',
    reason: 'No adequate evidence.',
    emails: [],
    skills: [],
    sources: [],
  });
  expect(
    (await h.sql('SELECT status FROM glyph_sdr_drafts')).rows[0].status,
  ).toBe('insufficient');
});
test('previews actual selected recipients and rejects a forged preview or approval flag', async () => {
  const owner = h.identity(),
    a = await contact(h, owner),
    b = await contact(h, owner, 'blair@company.com', 'Blair');
  const d = await draft(h, owner, { recipientIds: [a, b] });
  const p = await (await preview(h, d)).json();
  expect(p.recipients).toHaveLength(2);
  expect(p.steps[0].body).not.toContain('{{');
  const selected = await (
    await request(h, owner, `drafts/${d.id}/preview`, 'POST', {
      revision: 1,
      contactId: b,
    })
  ).json();
  expect(selected.steps[0].body).toContain('Hello Blair');
  expect(selected.previewToken).toBe(p.previewToken);
  expect(
    (
      await request(h, owner, `drafts/${d.id}/approve`, 'POST', {
        revision: 1,
        confirmed: true,
        previewToken: 'a'.repeat(64),
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request(h, owner, `drafts/${d.id}`, 'PATCH', {
        revision: 1,
        steps: steps(),
        recipientIds: [a],
        status: 'approved',
      })
    ).status,
  ).toBe(400);
});
test('approval creates only a paused sequence and is idempotent without any enrollment', async () => {
  const d = await draft(h, h.identity());
  const first = await (await approve(h, d)).json();
  expect(first.status).toBe('approved');
  expect((await approve(h, d)).status).toBe(200);
  expect((await h.sql('SELECT status FROM glyph_sequences')).rows).toEqual([
    { status: 'paused' },
  ]);
  expect(
    (await h.sql('SELECT count(*)::int n FROM glyph_sequences')).rows[0].n,
  ).toBe(1);
  expect(
    (await h.sql('SELECT count(*)::int n FROM glyph_sequence_enrollments'))
      .rows[0].n,
  ).toBe(0);
});
test('edits invalidate approval and stale previews, preserving the sequence pause boundary', async () => {
  const d = await draft(h, h.identity()),
    p = await (await preview(h, d)).json();
  await approve(h, d);
  const next = steps();
  next[1].body = 'A revised follow-up for human review.';
  const response = await request(h, d.owner, `drafts/${d.id}`, 'PATCH', {
    revision: 1,
    steps: next,
    recipientIds: d.recipientIds,
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    revision: 2,
    status: 'draft',
    approvedAt: null,
  });
  expect(
    (
      await request(h, d.owner, `drafts/${d.id}/approve`, 'POST', {
        revision: 1,
        confirmed: true,
        previewToken: p.previewToken,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request(h, d.owner, `drafts/${d.id}/enroll`, 'POST', {
        revision: 2,
        confirmed: true,
      })
    ).status,
  ).toBe(409);
});
test('changed recipient details invalidate an otherwise current preview', async () => {
  const d = await draft(h, h.identity()),
    p = await (await preview(h, d)).json();
  await h.sql('UPDATE glyph_contacts SET first_name=$1 WHERE id=$2', [
    'Changed',
    d.recipientIds[0],
  ]);
  const approval = await request(h, d.owner, `drafts/${d.id}/approve`, 'POST', {
    revision: 1,
    confirmed: true,
    previewToken: p.previewToken,
  });
  expect(approval.status).toBe(409);
  expect(
    (await h.sql('SELECT count(*)::int n FROM glyph_sequences')).rows[0].n,
  ).toBe(0);
});
test('explicit enrollment atomically checks the approved revision and cannot be replayed to resume a pause', async () => {
  const d = await draft(h, h.identity()),
    prepared = await prepareEnrollment(h, d);
  await expect(prepared.enroll(0)).rejects.toMatchObject({ status: 409 });
  expect(await prepared.enroll()).toMatchObject({ enrolled: 1 });
  await h.sql("UPDATE glyph_sequences SET status='paused' WHERE id=$1", [
    prepared.saved.sequenceId,
  ]);
  expect(await prepared.enroll()).toMatchObject({ enrolled: 0, skipped: 1 });
  expect(
    (await h.sql('SELECT status FROM glyph_sequences')).rows[0].status,
  ).toBe('paused');
  expect(
    (
      await request(h, d.owner, `drafts/${d.id}`, 'PATCH', {
        revision: 1,
        steps: steps(),
        recipientIds: d.recipientIds,
      })
    ).status,
  ).toBe(409);
});
test('generic sequence enrollment, added recipients and direct sequence copy edits cannot bypass SDR review', async () => {
  const d = await draft(h, h.identity()),
    prepared = await prepareEnrollment(h, d);
  await h.sql("UPDATE glyph_sequences SET status='active' WHERE id=$1", [
    prepared.saved.sequenceId,
  ]);
  const { enrollPreparedSequenceContacts } =
    await import('../../artifacts/api-server/src/lib/sequence-enrollment');
  await expect(
    enrollPreparedSequenceContacts(
      d.owner,
      prepared.saved.sequenceId,
      d.recipientIds,
      prepared.prepared,
    ),
  ).rejects.toMatchObject({ status: 409 });
  const extra = await contact(h, d.owner, 'other@company.com');
  await expect(
    enrollPreparedSequenceContacts(
      d.owner,
      prepared.saved.sequenceId,
      [...d.recipientIds, extra],
      prepared.prepared,
      new Map(),
      { id: d.id, revision: 1 },
    ),
  ).rejects.toMatchObject({ status: 409 });
  const { updateSequence } =
    await import('../../artifacts/api-server/src/lib/sequences');
  await expect(
    updateSequence(d.owner, prepared.saved.sequenceId, { steps: steps() }),
  ).rejects.toMatchObject({ status: 409 });
});
test('newly opted-out Salesforce recipients are blocked during preview and again before enrollment', async () => {
  const d = await draft(h, h.identity()),
    prepared = await prepareEnrollment(h, d);
  await h.sql(`INSERT INTO glyph_salesforce_crm_sync(object_type,organization_id) VALUES('Lead','org-fixture');
    INSERT INTO glyph_salesforce_crm_records
    (organization_id,object_type,salesforce_id,name,email,opted_out,run_id)
    VALUES('org-fixture','Lead','00Q000000000001AAA','Alex','alex@company.com',true,'run-fixture')`);
  expect((await preview(h, d)).status).toBe(409);
  await expect(prepared.enroll()).rejects.toMatchObject({ status: 409 });
  expect(
    (await h.sql('SELECT count(*)::int n FROM glyph_sequence_enrollments'))
      .rows[0].n,
  ).toBe(0);
});
test('manual retry is explicit, budgeted, revision-changing and leaves old approvals unusable', async () => {
  const d = await draft(h, h.identity());
  await enable(d.owner);
  await approve(h, d);
  await h.sql(
    "UPDATE glyph_sdr_drafts SET updated_at=now()-interval '2 minutes'",
  );
  expect(
    (
      await request(h, d.owner, `drafts/${d.id}/retry`, 'POST', {
        revision: 1,
        confirmed: false,
      })
    ).status,
  ).toBe(400);
  const retry = await request(h, d.owner, `drafts/${d.id}/retry`, 'POST', {
    revision: 1,
    confirmed: true,
  });
  expect(retry.status).toBe(202);
  expect(await retry.json()).toMatchObject({
    revision: 2,
    status: 'queued',
    approvedAt: null,
  });
  expect(
    (await h.sql('SELECT generation_requests FROM glyph_sdr_automation'))
      .rows[0].generation_requests,
  ).toBe(1);
  expect(
    (
      await request(h, d.owner, `drafts/${d.id}/enroll`, 'POST', {
        revision: 1,
        confirmed: true,
      })
    ).status,
  ).toBe(409);
});
test('research completion caches evidence and creates one paused private draft, never implicit consent', async () => {
  const owner = h.identity();
  await contact(h, owner);
  edge.proxy.mockResolvedValue(json({ organization: null }));
  ai.create.mockImplementation((params) =>
    Promise.resolve(
      params.tools
        ? nativePages([['https://company.com/news', pageText]])
        : modelText({ signals: [] }),
    ),
  );
  expect(
    (
      await h.request('/companies/company.com/research', {
        user: owner,
        method: 'POST',
        body: { confirmed: true },
      })
    ).status,
  ).toBe(202);
  const { runCompanyResearchBatch } =
    await import('../../artifacts/api-server/src/lib/company-research-worker');
  await runCompanyResearchBatch();
  await runCompanyResearchBatch();
  const rows = await request(h, owner, 'drafts');
  expect(rows.status).toBe(200);
  const saved = await rows.json();
  expect(saved).toHaveLength(1);
  expect(saved[0].status).toBe('insufficient');
  expect(ai.create).toHaveBeenCalledTimes(2);
  expect(
    (await h.sql('SELECT evidence FROM glyph_company_research')).rows[0]
      .evidence,
  ).toContain(pageText);
});
