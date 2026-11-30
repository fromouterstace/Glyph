import { fixtureId } from '../../lib/database-fixture.mjs';

export const offering =
  'Frevana helps marketing teams plan and review creative outreach using approved public company context.';
export const pageText =
  'Company.com announced a new creative product for ecommerce marketing teams on November 20, 2026.';
export const steps = () =>
  [1, 48, 72].map((delayHours) => ({
    subject: 'Company.com creative workflows',
    body: 'Hello {{First name}},\nYour public company product announcement is relevant to creative workflows. Reply to decline further email.',
    delayHours,
  }));
export async function contact(
  h,
  owner,
  email = 'alex@company.com',
  first = 'Alex',
) {
  const id = fixtureId();
  await h.sql(
    `INSERT INTO glyph_contacts(id,owner_id,first_name,last_name,email,email_suffix)
    VALUES($1,$2,$3,'Fixture',$4,$5)`,
    [id, owner, first, email, email.split('@')[1]],
  );
  return id;
}
export async function draft(
  h,
  owner,
  { recipientIds, status = 'draft', evidence = true } = {},
) {
  const id = fixtureId(),
    researchId = fixtureId();
  const contacts = recipientIds ?? [await contact(h, owner)];
  const source = [
    {
      id: 'e1',
      url: 'https://company.com/news',
      title: 'Public announcement',
      text: pageText,
      verification: 'page_verified',
      sourceKind: 'official',
      verifiedAt: '2026-11-29T00:00:00Z',
    },
  ];
  const { skillRevision } =
    await import('../../../artifacts/api-server/src/lib/anthropic-skills');
  await h.sql(
    `INSERT INTO glyph_company_research(id,owner_id,domain,status,evidence)
    VALUES($1,$2,'company.com','completed',$3)`,
    [researchId, owner, JSON.stringify(evidence ? source : [])],
  );
  await h.sql(
    `INSERT INTO glyph_sdr_drafts
    (id,owner_id,domain,research_id,offering,status,steps,recipient_ids,skill_revision,automatic)
    VALUES($1,$2,'company.com',$3,$4,$5,$6,$7,$8,false)`,
    [
      id,
      owner,
      researchId,
      offering,
      status,
      JSON.stringify(status === 'draft' ? steps() : []),
      JSON.stringify(contacts),
      skillRevision,
    ],
  );
  return { id, owner, recipientIds: contacts, revision: 1, researchId };
}
export const request = (h, owner, path, method = 'GET', body) =>
  h.request(`/sdr/${path}`, { user: owner, method, body });
export const preview = (h, d) =>
  request(h, d.owner, `drafts/${d.id}/preview`, 'POST', {
    revision: d.revision,
  });
export async function approve(h, d) {
  const p = await preview(h, d);
  if (p.status !== 200)
    throw new Error(`Fixture preview failed: ${p.status} ${await p.text()}`);
  return request(h, d.owner, `drafts/${d.id}/approve`, 'POST', {
    revision: d.revision,
    previewToken: (await p.json()).previewToken,
    confirmed: true,
  });
}
export async function prepareEnrollment(h, d) {
  const response = await approve(h, d);
  if (response.status !== 200)
    throw new Error(
      `Fixture approval failed: ${response.status} ${await response.text()}`,
    );
  const saved = await response.json();
  const { enrollPreparedSequenceContacts } =
    await import('../../../artifacts/api-server/src/lib/sequence-enrollment');
  const { mailbox } = await import('./service-harness.mjs');
  const prepared = {
    ownerId: d.owner,
    mailboxEmail: mailbox,
    publicOrigin: 'https://glyph.example',
  };
  const enroll = (revision = d.revision) =>
    enrollPreparedSequenceContacts(
      d.owner,
      saved.sequenceId,
      d.recipientIds,
      prepared,
      new Map(),
      { id: d.id, revision },
    );
  return { saved, prepared, enroll };
}
