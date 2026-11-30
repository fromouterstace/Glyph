import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  glyphCompanyResearch as research,
  glyphSdrDrafts as drafts,
  glyphSdrAutomation as settings,
  glyphSdrDiscoveries as discoveries,
} from '@workspace/db';
import { RetrySdrDraftBody } from '@workspace/api-zod';
import { withOwnerTransaction, type OwnerTransaction } from './owner-database';
import { skillCatalog, skillRevision } from './anthropic-skills';
import {
  loadSelectedSkills,
  parseSkillSelection,
  skillRoutingInstructions,
} from './skill-routing';
import { skillResultText } from './skill-run-policy';
import { managedResearchClient } from './company-research-client';
import {
  evidenceSchema,
  isAttributedEvidence,
} from './company-research-policy';
import {
  outreachGeneration,
  outreachInstructions,
  SdrOutreachError,
} from './sdr-outreach-policy';
import {
  assertDraftRevision,
  lockDraftForReview,
  pauseBoundDraftSequence,
  publicSdrDraft,
  validateSdrCopy,
} from './sdr-draft-store';
import { reserveSdrGeneration } from './sdr-draft-budget';

export async function enqueueResearchDraft(
  tx: OwnerTransaction,
  job: typeof research.$inferSelect,
) {
  const [intent] = await tx
    .select()
    .from(discoveries)
    .where(
      and(
        eq(discoveries.ownerId, job.ownerId),
        eq(discoveries.domain, job.domain),
        eq(discoveries.researchId, job.id),
      ),
    );
  if (!intent) return; // Ordinary periodic monitoring never authorizes extra paid drafting.
  const automatic = intent.state !== 'manual';
  const [savedSetting] = await tx
    .select()
    .from(settings)
    .where(eq(settings.ownerId, job.ownerId));
  const setting = savedSetting ?? { enabled: false, offering: '' };
  const offering = setting.offering;
  const error =
    automatic && !setting.enabled
      ? 'Automatic drafting is paused. Retry explicitly with usage consent to generate these emails.'
      : offering.trim().length >= 30
        ? null
        : 'Add your offering context in Anthropic SDR, then retry this draft.';
  const [created] = await tx
    .insert(drafts)
    .values({
      id: randomUUID(),
      ownerId: job.ownerId,
      domain: job.domain,
      researchId: job.id,
      offering,
      automatic,
      skillRevision,
      status: error ? 'insufficient' : 'queued',
      error,
    })
    .onConflictDoNothing()
    .returning({ id: drafts.id });
  if (created && !error) {
    try {
      await reserveSdrGeneration(tx, job.ownerId);
    } catch (failure) {
      if (!(failure instanceof SdrOutreachError)) throw failure;
      await tx
        .update(drafts)
        .set({ status: 'insufficient', error: failure.message })
        .where(eq(drafts.id, created.id));
    }
  }
}

export async function retrySdrDraft(
  ownerId: string,
  id: string,
  body: unknown,
) {
  const parsed = RetrySdrDraftBody.strict().safeParse(body);
  if (!parsed.success || !parsed.data.confirmed)
    throw new SdrOutreachError(
      400,
      'Confirm generation and its AI usage charges.',
    );
  return withOwnerTransaction(ownerId, async (tx) => {
    const row = await lockDraftForReview(tx, ownerId, id);
    assertDraftRevision(row, parsed.data.revision);
    if (['enrolled', 'queued', 'running'].includes(row.status))
      throw new SdrOutreachError(
        409,
        'This draft cannot be regenerated in its current state.',
      );
    if (Date.now() - row.updatedAt.getTime() < 60_000)
      throw new SdrOutreachError(
        429,
        'Wait one minute between generation requests for this draft.',
      );
    const offering = await reserveSdrGeneration(tx, ownerId);
    const [updated] = await tx
      .update(drafts)
      .set({
        status: 'queued',
        revision: row.revision + 1,
        offering,
        automatic: false,
        approvalHash: null,
        approvedAt: null,
        approvedRecipients: [],
        error: null,
        steps: [],
        attempts: 0,
        nextAt: new Date(),
        updatedAt: new Date(),
        skillRevision,
      })
      .where(eq(drafts.id, id))
      .returning();
    await pauseBoundDraftSequence(tx, row);
    return publicSdrDraft(updated);
  });
}

export async function generateSdrDraft(
  row: typeof drafts.$inferSelect,
  evidenceValue: unknown,
) {
  const evidence = evidenceSchema
    .array()
    .max(12)
    .parse(evidenceValue)
    .filter(isAttributedEvidence);
  if (!evidence.length || evidence.every((e) => e.text.length < 80))
    return {
      status: 'insufficient' as const,
      reason: 'Insufficient company evidence; request research again.',
      emails: [],
      evidenceIds: [],
      skills: [],
      sources: [],
    };
  const client = managedResearchClient();
  const task =
    'Draft exactly three company-personalized outreach emails grounded in supplied research and offering context.';
  const routing = await client.messages.create(
    {
      model: 'claude-sonnet-5-5',
      max_tokens: 8192,
      system: skillRoutingInstructions,
      messages: [
        {
          role: 'user',
          content: JSON.stringify({
            task,
            domain: row.domain,
            offering: row.offering,
            startingSkill: 'sales:draft-outreach',
            catalog: skillCatalog.map(({ id, description }) => ({
              id,
              description,
            })),
          }),
        },
      ],
    },
    { timeout: 20000 },
  );
  const loaded = loadSelectedSkills(
    parseSkillSelection(skillResultText(routing)),
  );
  const response = await client.messages.create({
    model: 'claude-sonnet-5-5',
    max_tokens: 8192,
    system: outreachInstructions,
    messages: [
      {
        role: 'user',
        content: JSON.stringify({
          task,
          domain: row.domain,
          offering: row.offering,
          evidence,
          skills: loaded.skills.map((s) => s.id),
          workflow: loaded.resources,
        }),
      },
    ],
  });
  const parsed = outreachGeneration.parse(
    JSON.parse(skillResultText(response)),
  );
  if (parsed.status === 'draft') {
    parsed.emails = parsed.emails.map((email) => ({
      ...email,
      subject: parsed.emails[0].subject,
    }));
    validateSdrCopy(parsed.emails);
  }
  if (parsed.evidenceIds.some((id) => !evidence.some((e) => e.id === id)))
    throw new SdrOutreachError(
      422,
      'The draft cited unsupported research evidence.',
    );
  const sources = evidence
    .filter((e) => parsed.evidenceIds.includes(e.id))
    .map((e) => ({
      url: e.url,
      title: e.title,
      verification: e.verification ?? 'provider_reported',
      observedAt: e.verifiedAt ?? new Date().toISOString(),
    }));
  return { ...parsed, skills: loaded.skills.map((s) => s.id), sources };
}
