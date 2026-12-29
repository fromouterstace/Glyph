import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, lt, sql } from 'drizzle-orm';
import { db, glyphAnthropicSkillRuns } from '@workspace/db';
import {
  ANTHROPIC_SKILL_SOURCE_COMMIT,
  type AnthropicSkill,
} from './anthropic-skill-catalog';

const RUN_LIMIT = 5;
const RUN_WINDOW_MS = 60_000;
const RUN_HISTORY_LIMIT = 20;
const RUN_STALE_MS = 2 * 60_000;

export class AnthropicSkillRunError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function createAnthropicSkillRun(
  ownerId: string,
  skill: AnthropicSkill,
  sourceFiles: string[],
) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${ownerId}, 0))`,
    );
    const recent = await tx
      .select({ id: glyphAnthropicSkillRuns.id })
      .from(glyphAnthropicSkillRuns)
      .where(
        and(
          eq(glyphAnthropicSkillRuns.ownerId, ownerId),
          gt(
            glyphAnthropicSkillRuns.createdAt,
            new Date(Date.now() - RUN_WINDOW_MS),
          ),
        ),
      )
      .limit(RUN_LIMIT);
    if (recent.length >= RUN_LIMIT)
      throw new AnthropicSkillRunError(
        'You reached the skill-run limit. Try again in about a minute.',
        429,
      );
    const now = new Date();
    const [run] = await tx
      .insert(glyphAnthropicSkillRuns)
      .values({
        id: randomUUID(),
        ownerId,
        plugin: skill.plugin,
        skillId: skill.id.split('/')[1],
        skillName: skill.name,
        status: 'running',
        sourceCommit: ANTHROPIC_SKILL_SOURCE_COMMIT,
        sourceFiles,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return run;
  });
}

export async function completeAnthropicSkillRun(
  ownerId: string,
  runId: string,
  result: string,
) {
  const [run] = await db
    .update(glyphAnthropicSkillRuns)
    .set({
      status: 'completed',
      result,
      failureCode: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(glyphAnthropicSkillRuns.ownerId, ownerId),
        eq(glyphAnthropicSkillRuns.id, runId),
        eq(glyphAnthropicSkillRuns.status, 'running'),
      ),
    )
    .returning();
  if (!run)
    throw new AnthropicSkillRunError(
      'The skill run is no longer available.',
      404,
    );
  return run;
}

export async function failAnthropicSkillRun(
  ownerId: string,
  runId: string,
  failureCode: 'provider_unavailable' | 'empty_response',
) {
  const [run] = await db
    .update(glyphAnthropicSkillRuns)
    .set({
      status: 'failed',
      result: null,
      failureCode,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(glyphAnthropicSkillRuns.ownerId, ownerId),
        eq(glyphAnthropicSkillRuns.id, runId),
        eq(glyphAnthropicSkillRuns.status, 'running'),
      ),
    )
    .returning();
  if (!run)
    throw new AnthropicSkillRunError(
      'The skill run is no longer available.',
      404,
    );
  return run;
}

export async function listAnthropicSkillRuns(ownerId: string) {
  await failStaleRuns(ownerId);
  return db
    .select()
    .from(glyphAnthropicSkillRuns)
    .where(eq(glyphAnthropicSkillRuns.ownerId, ownerId))
    .orderBy(desc(glyphAnthropicSkillRuns.createdAt))
    .limit(RUN_HISTORY_LIMIT);
}

export async function getAnthropicSkillRun(ownerId: string, runId: string) {
  await failStaleRuns(ownerId);
  const [run] = await db
    .select()
    .from(glyphAnthropicSkillRuns)
    .where(
      and(
        eq(glyphAnthropicSkillRuns.ownerId, ownerId),
        eq(glyphAnthropicSkillRuns.id, runId),
      ),
    )
    .limit(1);
  return run ?? null;
}

async function failStaleRuns(ownerId: string) {
  const now = new Date();
  await db
    .update(glyphAnthropicSkillRuns)
    .set({
      status: 'failed',
      result: null,
      failureCode: 'provider_unavailable',
      updatedAt: now,
    })
    .where(
      and(
        eq(glyphAnthropicSkillRuns.ownerId, ownerId),
        eq(glyphAnthropicSkillRuns.status, 'running'),
        lt(
          glyphAnthropicSkillRuns.updatedAt,
          new Date(now.getTime() - RUN_STALE_MS),
        ),
      ),
    );
}
