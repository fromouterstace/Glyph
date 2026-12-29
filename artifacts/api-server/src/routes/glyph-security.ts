import { Router } from 'express';
import { createHash } from 'node:crypto';
import { clerkClient, getAuth } from '@clerk/express';
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import {
  db,
  glyphMcpClients,
  glyphMcpTokens,
  glyphSystemEvents,
} from '@workspace/db';
import {
  GetAccountSecurityQueryParams,
  GetAccountSecurityResponse,
  RevokeAccountMcpClientBody,
  RevokeAccountMcpClientResponse,
  RevokeAccountSessionBody,
  RevokeAccountSessionResponse,
} from '@workspace/api-zod';
import {
  accountSecurityChecks,
  securitySession,
  summarizeMcpClients,
} from '../lib/account-security';
import {
  getTrustedRequestOrigin,
  isSameTrustedOrigin,
} from '../middlewares/clerkProxyMiddleware';
import { announceSession } from '../lib/session-notices';

const router = Router();

function confirmedRevocation(
  result: { id: string; userId: string; status: string },
  id: string,
  ownerId: string,
) {
  return (
    result.id === id && result.userId === ownerId && result.status === 'revoked'
  );
}

async function storedSecurityCounts(ownerId: string, now: Date) {
  const [events, activeGrants] = await Promise.all([
    db
      .select({ eventType: glyphSystemEvents.eventType, value: count() })
      .from(glyphSystemEvents)
      .where(eq(glyphSystemEvents.ownerId, ownerId))
      .groupBy(glyphSystemEvents.eventType),
    db
      .select({
        clientId: glyphMcpTokens.clientId,
        clientName: glyphMcpClients.clientName,
        scopes: glyphMcpTokens.scopes,
        createdAt: glyphMcpTokens.createdAt,
      })
      .from(glyphMcpTokens)
      .leftJoin(
        glyphMcpClients,
        eq(glyphMcpTokens.clientId, glyphMcpClients.clientId),
      )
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
    activeMcpGrantCount: activeGrants.length,
    mcpClients: summarizeMcpClients(activeGrants),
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

router.post(
  '/glyph/security/sessions/revoke',
  async (req, res): Promise<void> => {
    res.set('Cache-Control', 'private, no-store');
    const { userId, sessionId } = getAuth(req);
    if (!userId || !sessionId) {
      res.status(401).json({ error: 'A signed-in session is required.' });
      return;
    }
    if (!isSameTrustedOrigin(req.get('origin'), getTrustedRequestOrigin(req))) {
      res
        .status(403)
        .json({ error: 'A same-origin browser request is required.' });
      return;
    }
    const parsed = RevokeAccountSessionBody.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'Invalid session reference or pagination.' });
      return;
    }
    try {
      // Resolve only within this owner's bounded page. Never accept a raw
      // provider session ID or a caller-supplied owner as revocation authority.
      const history = await clerkClient.sessions.getSessionList({
        userId,
        offset: parsed.data.offset,
        limit: 100,
      });
      const target = history.data.find(
        (item) =>
          item.userId === userId &&
          createHash('sha256').update(item.id).digest('hex') ===
            parsed.data.sessionFingerprint,
      );
      if (!target) {
        res
          .status(404)
          .json({ error: 'Session not found. Refresh the session list.' });
        return;
      }
      if (target.id === sessionId) {
        res
          .status(403)
          .json({ error: 'Use browser sign-out to log out this session.' });
        return;
      }
      const current = await clerkClient.sessions.getSession(target.id);
      if (current.userId !== userId || current.id !== target.id) {
        res
          .status(404)
          .json({ error: 'Session not found. Refresh the session list.' });
        return;
      }
      if (current.status !== 'active') {
        res.status(409).json({
          error: 'This session has already ended. Refresh the session list.',
        });
        return;
      }
      const revoked = await clerkClient.sessions.revokeSession(current.id);
      if (!confirmedRevocation(revoked, current.id, userId))
        throw new Error('Session revocation was not confirmed.');
      void announceSession('LOGOUT', userId, current.id, req);
      res.json(RevokeAccountSessionResponse.parse({ ok: true }));
    } catch {
      // A provider failure can be ambiguous. Do not retry or expose its response.
      res.status(502).json({
        error:
          'Session logout could not be confirmed. Refresh the list before trying again.',
      });
    }
  },
);

router.post('/glyph/security/mcp/revoke', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'private, no-store');
  const { userId, sessionId } = getAuth(req);
  if (!userId || !sessionId) {
    res.status(401).json({ error: 'A signed-in session is required.' });
    return;
  }
  if (!isSameTrustedOrigin(req.get('origin'), getTrustedRequestOrigin(req))) {
    res
      .status(403)
      .json({ error: 'A same-origin browser request is required.' });
    return;
  }
  const parsed = RevokeAccountMcpClientBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid MCP client reference.' });
    return;
  }
  const now = new Date();
  // Retain token rows as tombstones; never physically delete grant records.
  const revoked = await db
    .update(glyphMcpTokens)
    .set({ revokedAt: now, updatedAt: now })
    .where(
      and(
        eq(glyphMcpTokens.ownerId, userId),
        eq(glyphMcpTokens.clientId, parsed.data.clientId),
        isNull(glyphMcpTokens.revokedAt),
        gt(glyphMcpTokens.refreshExpiresAt, now),
      ),
    )
    .returning({ id: glyphMcpTokens.id });
  if (revoked.length === 0) {
    res.status(409).json({
      error: 'No active grants remain for this MCP client. Refresh the list.',
    });
    return;
  }
  res.json(
    RevokeAccountMcpClientResponse.parse({
      ok: true,
      revokedCount: revoked.length,
    }),
  );
});

export default router;
