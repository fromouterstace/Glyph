import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { and, asc, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db, glyphAnthropicSkillRuns } from '@workspace/db';
import {
  ANTHROPIC_SKILL_SOURCE_COMMIT,
  type AnthropicSkill,
} from './anthropic-skill-catalog';

const RUN_LIMIT = 5;
const RUN_WINDOW_MS = 60_000;
const RUN_HISTORY_LIMIT = 20;
const RUN_QUEUE_LIMIT = 20;
const RUN_STALE_MS = 10 * 60_000;
const QUEUE_POLL_MS = 1_000;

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
    await failStaleRunsInTransaction(tx, ownerId, new Date(Date.now()));
    const [pending] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(glyphAnthropicSkillRuns)
      .where(
        and(
          eq(glyphAnthropicSkillRuns.ownerId, ownerId),
          eq(glyphAnthropicSkillRuns.status, 'running'),
          isNull(glyphAnthropicSkillRuns.startedAt),
        ),
      );
    if ((pending?.count ?? 0) >= RUN_QUEUE_LIMIT)
      throw new AnthropicSkillRunError(
        'Your skill-run queue is full. Wait for a run to finish, then try again.',
        503,
      );
    const now = new Date(Date.now());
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
        startedAt: null,
      })
      .returning();
    return run;
  });
}

export async function startAnthropicSkillRunWhenCapacityIsAvailable(
  ownerId: string,
  runId: string,
) {
  const deadline = Date.now() + RUN_STALE_MS;
  while (Date.now() < deadline) {
    const outcome = await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${ownerId}, 0))`,
      );
      const now = new Date(Date.now());
      await failStaleRunsInTransaction(tx, ownerId, now);
      const [run] = await tx
        .select({
          status: glyphAnthropicSkillRuns.status,
          startedAt: glyphAnthropicSkillRuns.startedAt,
        })
        .from(glyphAnthropicSkillRuns)
        .where(
          and(
            eq(glyphAnthropicSkillRuns.ownerId, ownerId),
            eq(glyphAnthropicSkillRuns.id, runId),
          ),
        )
        .limit(1);
      if (!run) return { kind: 'missing' as const };
      if (run.status !== 'running') return { kind: 'finished' as const };
      if (run.startedAt) return { kind: 'already-started' as const };

      const [next] = await tx
        .select({ id: glyphAnthropicSkillRuns.id })
        .from(glyphAnthropicSkillRuns)
        .where(
          and(
            eq(glyphAnthropicSkillRuns.ownerId, ownerId),
            eq(glyphAnthropicSkillRuns.status, 'running'),
            isNull(glyphAnthropicSkillRuns.startedAt),
          ),
        )
        .orderBy(
          asc(glyphAnthropicSkillRuns.createdAt),
          asc(glyphAnthropicSkillRuns.id),
        )
        .limit(1);
      if (next?.id !== runId)
        return { kind: 'wait' as const, waitMs: QUEUE_POLL_MS };

      const recentStarts = await tx
        .select({ startedAt: glyphAnthropicSkillRuns.startedAt })
        .from(glyphAnthropicSkillRuns)
        .where(
          and(
            eq(glyphAnthropicSkillRuns.ownerId, ownerId),
            inArray(glyphAnthropicSkillRuns.status, [
              'running',
              'completed',
              'failed',
            ]),
            gt(
              glyphAnthropicSkillRuns.startedAt,
              new Date(now.getTime() - RUN_WINDOW_MS),
            ),
          ),
        )
        .orderBy(asc(glyphAnthropicSkillRuns.startedAt))
        .limit(RUN_LIMIT);
      if (recentStarts.length >= RUN_LIMIT) {
        const firstStart = recentStarts[0]?.startedAt;
        return {
          kind: 'wait' as const,
          waitMs: firstStart
            ? Math.max(
                QUEUE_POLL_MS,
                firstStart.getTime() + RUN_WINDOW_MS - now.getTime() + 25,
              )
            : QUEUE_POLL_MS,
        };
      }

      const [started] = await tx
        .update(glyphAnthropicSkillRuns)
        .set({ startedAt: now, updatedAt: now })
        .where(
          and(
            eq(glyphAnthropicSkillRuns.ownerId, ownerId),
            eq(glyphAnthropicSkillRuns.id, runId),
            eq(glyphAnthropicSkillRuns.status, 'running'),
            isNull(glyphAnthropicSkillRuns.startedAt),
          ),
        )
        .returning({ id: glyphAnthropicSkillRuns.id });
      return started
        ? { kind: 'started' as const }
        : { kind: 'finished' as const };
    });

    if (outcome.kind === 'started') return true;
    if (outcome.kind === 'already-started') return false;
    if (outcome.kind === 'finished') return false;
    if (outcome.kind === 'missing')
      throw new AnthropicSkillRunError('The skill run is unavailable.', 404);
    const waitMs = Math.max(1, Math.min(outcome.waitMs, deadline - Date.now()));
    await delay(waitMs);
  }

  await failAnthropicSkillRun(ownerId, runId, 'run_expired');
  return false;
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
      updatedAt: new Date(Date.now()),
    })
    .where(
      and(
        eq(glyphAnthropicSkillRuns.ownerId, ownerId),
        eq(glyphAnthropicSkillRuns.id, runId),
        eq(glyphAnthropicSkillRuns.status, 'running'),
        sql`${glyphAnthropicSkillRuns.startedAt} is not null`,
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
  failureCode:
    'provider_unavailable' | 'empty_response' | 'rate_limited' | 'run_expired',
) {
  const [run] = await db
    .update(glyphAnthropicSkillRuns)
    .set({
      status: 'failed',
      result: null,
      failureCode,
      updatedAt: new Date(Date.now()),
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
  const now = new Date(Date.now());
  await db
    .update(glyphAnthropicSkillRuns)
    .set({
      status: 'failed',
      result: null,
      failureCode: 'run_expired',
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

async function failStaleRunsInTransaction(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ownerId: string,
  now: Date,
) {
  await tx
    .update(glyphAnthropicSkillRuns)
    .set({
      status: 'failed',
      result: null,
      failureCode: 'run_expired',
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
