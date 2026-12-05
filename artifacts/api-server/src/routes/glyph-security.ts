import { Router } from 'express';
import { clerkClient, getAuth } from '@clerk/express';
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import { db, glyphMcpTokens, glyphSystemEvents } from '@workspace/db';
import {
  GetAccountSecurityQueryParams,
  GetAccountSecurityResponse,
} from '@workspace/api-zod';
import {
  accountSecurityChecks,
  securitySession,
} from '../lib/account-security';

const router = Router();

async function storedSecurityCounts(ownerId: string, now: Date) {
  const [events, [grants]] = await Promise.all([
    db
      .select({ eventType: glyphSystemEvents.eventType, value: count() })
      .from(glyphSystemEvents)
      .where(eq(glyphSystemEvents.ownerId, ownerId))
      .groupBy(glyphSystemEvents.eventType),
    db
      .select({ value: count() })
      .from(glyphMcpTokens)
      .where(
        and(
          eq(glyphMcpTokens.ownerId, ownerId),
          isNull(glyphMcpTokens.revokedAt),
          gt(glyphMcpTokens.refreshExpiresAt, now),
        ),
      ),
  ]);
  const counts = new Map(events.map((event) => [event.eventType, event.value]));
  return {
    observedLoginCount: counts.get('login_observed') ?? 0,
    deniedAdminCount: counts.get('admin_access_denied') ?? 0,
    activeMcpGrantCount: grants.value,
  };
}

router.get('/glyph/security', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'private, no-store');
  const { userId, sessionId } = getAuth(req);
  if (!userId || !sessionId) {
    res.status(401).json({ error: 'A signed-in session is required.' });
    return;
  }
  const parsed = GetAccountSecurityQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid security history pagination.' });
    return;
  }
  const { offset = 0, limit = 25 } = parsed.data;
  const now = new Date();
  const counts = await storedSecurityCounts(userId, now);
  try {
    const [user, current, history, active] = await Promise.all([
      clerkClient.users.getUser(userId),
      clerkClient.sessions.getSession(sessionId),
      clerkClient.sessions.getSessionList({ userId, limit, offset }),
      clerkClient.sessions.getSessionList({
        userId,
        status: 'active',
        limit: 1,
      }),
    ]);
    if (user.id !== userId || current.userId !== userId)
      throw new Error('Security provider ownership mismatch.');
    res.json(
      GetAccountSecurityResponse.parse({
        checkedAt: now.toISOString(),
        lastSignInAt:
          user.lastSignInAt == null
            ? null
            : new Date(user.lastSignInAt).toISOString(),
        activeSessionCount: active.totalCount,
        ...counts,
        checks: accountSecurityChecks({
          user,
          currentSession: current,
          activeSessionCount: active.totalCount,
          ...counts,
        }),
        sessions: history.data.map((session) =>
          securitySession(session, userId, sessionId),
        ),
        totalSessions: history.totalCount,
        offset,
        limit,
        hasMore: offset + history.data.length < history.totalCount,
      }),
    );
  } catch {
    // Never serialize provider errors: they can contain session or IP data.
    res.status(502).json({
      error: 'Account security details are temporarily unavailable.',
    });
  }
});

export default router;
