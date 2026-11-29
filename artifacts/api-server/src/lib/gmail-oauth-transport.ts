import { and, eq } from 'drizzle-orm';
import { db, glyphGmailConnections } from '@workspace/db';
import { z } from 'zod';
import {
  gmailOAuthConfig,
  calendarFreeBusyScope,
  calendarEventsOwnedScope,
  GmailAuthorizationError,
  googleOAuthFetch,
  openGmailSecret,
  sealGmailSecret,
} from './gmail-oauth-config';
import { createGmailReadGate } from './gmail-rate-limit';

export const gmailTokenSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number().finite(),
  scopes: z.array(z.string()).optional(),
});
export const googleTokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  token_type: z.string().refine((value) => value.toLowerCase() === 'bearer'),
  expires_in: z.number().positive().max(86_400),
  scope: z.string().optional(),
});
const gates = new Map<
  string,
  { gate: ReturnType<typeof createGmailReadGate>; lastUsed: number }
>();
const calendarGates = new Map<
  string,
  { gate: ReturnType<typeof createGmailReadGate>; lastUsed: number }
>();

export async function personalGmailConnection(ownerId: string) {
  const [row] = await db
    .select()
    .from(glyphGmailConnections)
    .where(eq(glyphGmailConnections.ownerId, ownerId));
  return row;
}

function connectionTokens(
  row: Awaited<ReturnType<typeof personalGmailConnection>>,
  ownerId: string,
  generation: string,
) {
  if (!row?.encryptedTokens || row.generation !== generation)
    throw new GmailAuthorizationError(
      'Gmail was disconnected or changed. Reconnect and retry.',
    );
  return gmailTokenSchema.parse(
    JSON.parse(openGmailSecret(row.encryptedTokens, ownerId)),
  );
}

async function accessToken(
  ownerId: string,
  generation: string,
  readOnly: boolean,
) {
  // Fresh DB read, not a token cache: disconnects and generation changes still
  // fail closed. Healthy reads do not need a transaction or a row lock.
  if (readOnly) {
    const tokens = connectionTokens(
      await personalGmailConnection(ownerId),
      ownerId,
      generation,
    );
    if (tokens.expiresAt > Date.now() + 60_000) return tokens.accessToken;
  }
  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(glyphGmailConnections)
      .where(eq(glyphGmailConnections.ownerId, ownerId))
      .for('update');
    // Re-read under the lock: a concurrent refresh/reconnect may have completed.
    const tokens = connectionTokens(row, ownerId, generation);
    if (tokens.expiresAt > Date.now() + 60_000)
      return { token: tokens.accessToken };
    const config = gmailOAuthConfig();
    const response = await googleOAuthFetch(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        body: new URLSearchParams({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          refresh_token: tokens.refreshToken,
          grant_type: 'refresh_token',
        }),
      },
    );
    if (response.status === 400 || response.status === 401) {
      await tx
        .update(glyphGmailConnections)
        .set({ encryptedTokens: null, updatedAt: new Date() })
        .where(eq(glyphGmailConnections.ownerId, ownerId));
      return { token: null };
    }
    if (!response.ok)
      throw new GmailAuthorizationError(
        'Google could not refresh Gmail access. Try again.',
        502,
      );
    const data = googleTokenSchema.safeParse(await response.json());
    if (!data.success)
      throw new GmailAuthorizationError(
        'Google returned invalid authorization data.',
        502,
      );
    const next = {
      accessToken: data.data.access_token,
      refreshToken: data.data.refresh_token ?? tokens.refreshToken,
      expiresAt: Date.now() + data.data.expires_in * 1000,
      scopes: tokens.scopes,
    };
    await tx
      .update(glyphGmailConnections)
      .set({
        encryptedTokens: sealGmailSecret(JSON.stringify(next), ownerId),
        updatedAt: new Date(),
      })
      .where(eq(glyphGmailConnections.ownerId, ownerId));
    return { token: next.accessToken };
  });
  if (!result.token)
    throw new GmailAuthorizationError(
      'Google revoked Gmail access. Reconnect Gmail.',
    );
  return result.token;
}

export async function personalCalendarFreeBusy(
  ownerId: string,
  body: {
    timeMin: string;
    timeMax: string;
    items: [{ id: 'primary' }];
  },
) {
  const connection = await personalGmailConnection(ownerId);
  if (!connection?.encryptedTokens)
    throw new GmailAuthorizationError(
      'Connect your Google account to check calendar availability.',
      409,
    );
  const tokens = connectionTokens(connection, ownerId, connection.generation);
  if (!tokens.scopes?.includes(calendarFreeBusyScope))
    throw new GmailAuthorizationError(
      'Reconnect Google and approve Calendar free/busy access.',
      409,
    );
  const key = `${ownerId}:${connection.generation}`;
  let budget = calendarGates.get(key);
  if (!budget) {
    for (const [oldKey, old] of calendarGates) {
      if (Date.now() - old.lastUsed > 30 * 60_000 && old.gate.isIdle())
        calendarGates.delete(oldKey);
    }
    if (calendarGates.size >= 1000)
      throw new GmailAuthorizationError(
        'Calendar checks are busy. Try again.',
        503,
      );
    budget = { gate: createGmailReadGate(), lastUsed: Date.now() };
    calendarGates.set(key, budget);
  }
  budget.lastUsed = Date.now();
  const response = await budget.gate.run(async () => {
    const token = await accessToken(ownerId, connection.generation, true);
    return googleOAuthFetch('https://www.googleapis.com/calendar/v3/freeBusy', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  });
  // A Calendar rejection is not proof that the working Gmail grant was
  // revoked. Keep it intact and let the caller classify the provider failure.
  return response;
}

export async function personalCalendarEvent(
  ownerId: string,
  eventId: string,
  method: 'GET' | 'POST',
  event?: Record<string, unknown>,
) {
  if (!/^g[a-f0-9]{64}$/.test(eventId))
    throw new GmailAuthorizationError(
      'Unsupported Calendar event request.',
      400,
    );
  const connection = await personalGmailConnection(ownerId);
  if (!connection?.encryptedTokens)
    throw new GmailAuthorizationError(
      'Connect your Google account to book a time.',
      409,
    );
  const tokens = connectionTokens(connection, ownerId, connection.generation);
  if (!tokens.scopes?.includes(calendarEventsOwnedScope))
    throw new GmailAuthorizationError(
      'Enable Calendar booking access before sharing a booking link.',
      409,
    );
  const key = `${ownerId}:${connection.generation}`;
  let budget = calendarGates.get(key);
  if (!budget) {
    if (calendarGates.size >= 1000)
      throw new GmailAuthorizationError(
        'Calendar checks are busy. Try again.',
        503,
      );
    budget = { gate: createGmailReadGate(), lastUsed: Date.now() };
    calendarGates.set(key, budget);
  }
  budget.lastUsed = Date.now();
  return budget.gate.run(async () => {
    const token = await accessToken(ownerId, connection.generation, true);
    const eventUrl = `https://www.googleapis.com/calendar/v3/calendars/primary/events`;
    return googleOAuthFetch(
      method === 'GET'
        ? `${eventUrl}/${encodeURIComponent(eventId)}`
        : `${eventUrl}?sendUpdates=all`,
      {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        ...(event ? { body: JSON.stringify(event) } : {}),
      },
    );
  });
}

function assertPersonalGmailPath(path: string, init: RequestInit) {
  // Label discovery is read-only. Do not expand this to label mutations or
  // arbitrary Gmail paths when adding an importer endpoint.
  const labelRead =
    path === '/labels' && (init.method ?? 'GET').toUpperCase() === 'GET';
  if (
    (!labelRead && !/^\/(?:messages|profile)(?:[/?]|$)/.test(path)) ||
    path.includes('\\') ||
    path.includes('#')
  )
    throw new GmailAuthorizationError('Unsupported Gmail request.', 400);
}

function personalGmailBudget(ownerId: string, generation: string) {
  const key = `${ownerId}:${generation}`;
  let budget = gates.get(key);
  if (!budget) {
    for (const [oldKey, old] of gates) {
      if (Date.now() - old.lastUsed > 30 * 60_000 && old.gate.isIdle())
        gates.delete(oldKey);
    }
    if (gates.size >= 1000)
      throw new GmailAuthorizationError(
        'Gmail checks are busy. Try again.',
        503,
      );
    budget = { gate: createGmailReadGate(), lastUsed: Date.now() };
    gates.set(key, budget);
  }
  budget.lastUsed = Date.now();
  return budget;
}

export async function personalGmailRequest(
  ownerId: string,
  generation: string,
  path: string,
  init: RequestInit = {},
) {
  assertPersonalGmailPath(path, init);
  const budget = personalGmailBudget(ownerId, generation);
  const request = async () => {
    init.signal?.throwIfAborted();
    const token = await accessToken(
      ownerId,
      generation,
      (init.method ?? 'GET').toUpperCase() === 'GET',
    );
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    // Never retry a Gmail write, including a transport failure or a 401.
    const response = await googleOAuthFetch(
      `https://gmail.googleapis.com/gmail/v1/users/me${path}`,
      { ...init, headers },
    );
    if (response.status === 401) {
      await db
        .update(glyphGmailConnections)
        .set({ encryptedTokens: null, updatedAt: new Date() })
        .where(
          and(
            eq(glyphGmailConnections.ownerId, ownerId),
            eq(glyphGmailConnections.generation, generation),
          ),
        );
    }
    return response;
  };
  return (init.method ?? 'GET').toUpperCase() === 'GET'
    ? budget.gate.run(request, init.signal)
    : request();
}

export function forgetPersonalGmailGate(ownerId: string, generation: string) {
  gates.delete(`${ownerId}:${generation}`);
  calendarGates.delete(`${ownerId}:${generation}`);
}
