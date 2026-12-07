import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { reportBrowserHarness } from './helpers/salesforce-browser-harness.mjs';

let fixture, sequenceId;
beforeAll(async () => {
  fixture = await reportBrowserHarness();
}, 60_000);
afterAll(async () => fixture?.close(), 30_000);
beforeEach(async () => {
  fixture.state.stale = false;
  await fixture.h.sql(
    'TRUNCATE glyph_sequence_attempts,glyph_sequence_enrollments,glyph_sequences,glyph_contacts CASCADE',
  );
  const created = await fixture.h.request('/sequences', {
    user: 'system_admin',
    method: 'POST',
    body: {
      name: 'Browser report sequence',
      steps: [
        {
          subject: 'Hello {{First name}}',
          body: 'Reviewed browser copy',
          delayHours: 0,
        },
      ],
    },
  });
  expect(created.status).toBe(201);
  sequenceId = (await created.json()).id;
  expect(
    (
      await fixture.h.request(`/sequences/${sequenceId}`, {
        user: 'system_admin',
        method: 'PATCH',
        body: { status: 'active' },
      })
    ).status,
  ).toBe(200);
});

async function selectReport(page) {
  await page.goto(`https://glyph.example/sequences/${sequenceId}`);
  await page.getByText('Add contacts or leads', { exact: true }).click();
  await page
    .getByText('Add people from a Salesforce report', { exact: true })
    .click();
  await page.getByTestId('button-report-00O000000000001AAA').click();
  await page
    .getByRole('checkbox', { name: 'Select browser-lead@example.invalid' })
    .check();
  await page.getByTestId('checkbox-report-permission').check();
}
async function enrollments() {
  return (
    await fixture.h.sql('SELECT contact_email FROM glyph_sequence_enrollments')
  ).rows;
}

test('signed-in browser reviews report recipients and copy, enrolls and retains the result after reload', async () => {
  const context = await fixture.context();
  try {
    const page = await context.newPage();
    await selectReport(page);
    await page.getByTestId('input-sequence-name').waitFor();
    await page
      .getByTestId('input-step-body-0')
      .getByText('Reviewed browser copy', { exact: true })
      .waitFor();
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/enroll') && r.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Import and enroll selected', exact: true })
      .click();
    const accepted = await response;
    const result = await accepted.json();
    expect(accepted.status(), JSON.stringify(result)).toBe(200);
    await page
      .getByText('Imported 1 new contacts. Enrolled 1; skipped 0.', {
        exact: true,
      })
      .waitFor();
    expect(await enrollments()).toEqual([
      { contact_email: 'browser-lead@example.invalid' },
    ]);
    await page.reload();
    await page
      .getByTestId('list-enrollments')
      .getByText('browser-lead@example.invalid', { exact: true })
      .waitFor();
    expect(await enrollments()).toHaveLength(1);
  } finally {
    await context.close();
  }
}, 60_000);

test('changed report membership blocks browser enrollment without committing contacts', async () => {
  const context = await fixture.context();
  try {
    const page = await context.newPage();
    await selectReport(page);
    fixture.state.stale = true;
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/enroll') && r.request().method() === 'POST',
    );
    await page
      .getByRole('button', { name: 'Import and enroll selected', exact: true })
      .click();
    const rejected = await response;
    expect(rejected.status()).toBe(409);
    expect((await rejected.json()).error).toBe(
      'The report recipients changed. Refresh the report and review your selection again.',
    );
    await page
      .getByRole('alert')
      .filter({
        hasText:
          'The report recipients changed. Refresh the report and review your selection again.',
      })
      .waitFor();
    expect(await enrollments()).toHaveLength(0);
    expect(
      (await fixture.h.sql('SELECT count(*)::int AS n FROM glyph_contacts'))
        .rows[0].n,
    ).toBe(0);
  } finally {
    await context.close();
  }
}, 60_000);
