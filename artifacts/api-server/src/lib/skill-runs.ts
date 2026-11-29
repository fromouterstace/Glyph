import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { glyphSkillRuns as runs, type SkillRunRow } from '@workspace/db';
import { CreateSdrRunBody, GetSdrRunResponse } from '@workspace/api-zod';
import { withOwnerTransaction } from './owner-database';
import { loadSkill, skillRevision } from './anthropic-skills';
import { businessDomain } from './company-policy';
import { researchCompany } from './company-research-store';
import { SkillRunError } from './skill-run-policy';

export function publicSkillRun(row: SkillRunRow) {
  return GetSdrRunResponse.parse({
    id: row.id,
    skillId: row.skillId,
    revision: row.revision,
    prompt: row.prompt,
    companyDomain: row.companyDomain,
    status: row.status,
    result: row.result,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    mode: 'draft_only',
  });
}

export function listSkillRuns(ownerId: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const rows = await tx
      .select()
      .from(runs)
      .where(eq(runs.ownerId, ownerId))
      .orderBy(desc(runs.createdAt), desc(runs.id))
      .limit(50);
    return rows.map(publicSkillRun);
  });
}

export function readSkillRun(ownerId: string, id: string) {
  return withOwnerTransaction(ownerId, async (tx) => {
    const [row] = await tx
      .select()
      .from(runs)
      .where(and(eq(runs.ownerId, ownerId), eq(runs.id, id)));
    if (!row) throw new SkillRunError(404, 'Skill run not found.');
    return publicSkillRun(row);
  });
}

async function normalizedRunInput(ownerId: string, body: unknown) {
  const parsed = CreateSdrRunBody.strict().safeParse(body);
  if (!parsed.success || !parsed.data.confirmed)
    throw new SkillRunError(
      400,
      'Choose a skill, supply context, and confirm AI usage.',
    );
  const input = { ...parsed.data, prompt: parsed.data.prompt.trim() };
  if (input.prompt.length < 10 || !loadSkill(input.skillId))
    throw new SkillRunError(
      400,
      'Choose an available skill and provide at least ten characters of context.',
    );
  const domain = input.companyDomain
    ? businessDomain(input.companyDomain)
    : null;
  if (input.companyDomain && !domain)
    throw new SkillRunError(400, 'Enter a valid saved company domain.');
  if (domain) await researchCompany(ownerId, domain);
  return { ...input, domain };
}

export async function createSkillRun(ownerId: string, body: unknown) {
  const input = await normalizedRunInput(ownerId, body);
  if (
    !process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY ||
    !process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL
  )
    throw new SkillRunError(
      503,
      'Claude is not configured for this environment.',
    );
  return withOwnerTransaction(ownerId, async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${'sdr:' + ownerId}))`,
    );
    const [existing] = await tx
      .select()
      .from(runs)
      .where(
        and(eq(runs.ownerId, ownerId), eq(runs.requestKey, input.requestKey)),
      );
    if (existing) {
      if (
        existing.skillId !== input.skillId ||
        existing.prompt !== input.prompt ||
        existing.companyDomain !== input.domain
      )
        throw new SkillRunError(
          409,
          'This request key belongs to different inputs.',
        );
      return publicSkillRun(existing);
    }
    const recent = await tx
      .select({ status: runs.status })
      .from(runs)
      .where(
        and(
          eq(runs.ownerId, ownerId),
          gte(runs.createdAt, new Date(Date.now() - 86_400_000)),
        ),
      );
    const pending = await tx
      .select({ id: runs.id })
      .from(runs)
      .where(
        and(
          eq(runs.ownerId, ownerId),
          inArray(runs.status, ['queued', 'running']),
        ),
      )
      .limit(2);
    if (recent.length >= 20 || pending.length >= 2)
      throw new SkillRunError(
        429,
        'Limit: twenty runs per rolling day and two pending runs per account.',
      );
    const [row] = await tx
      .insert(runs)
      .values({
        id: randomUUID(),
        ownerId,
        requestKey: input.requestKey,
        skillId: input.skillId,
        revision: skillRevision,
        prompt: input.prompt,
        companyDomain: input.domain,
      })
      .returning();
    return publicSkillRun(row);
  });
}
