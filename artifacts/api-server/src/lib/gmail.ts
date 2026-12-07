import { randomBytes } from 'node:crypto';
import { logger, logSafeError } from './logger';
import {
  legacyGmailRequest,
  legacyGmailRequestWithSignal,
  legacyMailboxContext,
  legacyMailboxForOwner,
} from './gmail-legacy-adapter';
import {
  personalGmailConnection,
  personalGmailRequest,
} from './gmail-oauth-transport';
import { GmailAuthorizationError } from './gmail-oauth-config';
import type { MailboxContext } from './gmail-mailbox-types';
import { findSentMessage as findSentMessageByRfcId } from './gmail-sent-reconciliation';

export type { MailboxContext } from './gmail-mailbox-types';
export { legacyGmailRequest as gmailRequest };
export { legacyMailboxContext as mailboxContext };

export function findSentMessage(ownerId: string, rfcMessageId: string) {
  return findSentMessageByRfcId(userGmailRequest, ownerId, rfcMessageId);
}

async function mailboxForOwner(
  userId: string,
  forceProfile: boolean,
): Promise<MailboxContext | null> {
  const grant = await personalGmailConnection(userId);
  // A personal grant, including a disconnected grant, owns this account.
  // It must never fall back to the shared connector.
  if (!grant) return legacyMailboxForOwner(userId, forceProfile);
  if (!grant.encryptedTokens) return null;
  return {
    connectionId: grant.id,
    email: grant.email,
    generation: grant.generation,
    replyIdentity: grant.replyIdentity,
    identity: `${grant.id}:${grant.generation}:${grant.email}`,
  };
}

// Stable owner-bound facade: the personal and authorized legacy adapters stay
// separate, and a saved personal grant always takes precedence.
export async function userGmailRequest(
  ownerId: string,
  path: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
  expectedIdentity?: string,
  readTimeoutMs?: number,
) {
  const mailbox = await mailboxForOwner(ownerId, !expectedIdentity);
  if (!mailbox)
    throw new GmailAuthorizationError(
      'The connected Gmail account is unavailable for this user.',
    );
  if (expectedIdentity && mailbox.identity !== expectedIdentity)
    throw new GmailAuthorizationError(
      'Gmail connection changed. Retry after reconnecting.',
    );
  const signal =
    (init.method ?? 'GET').toUpperCase() === 'GET' && readTimeoutMs
      ? AbortSignal.timeout(readTimeoutMs)
      : undefined;
  if (mailbox.generation)
    return personalGmailRequest(ownerId, mailbox.generation, path, {
      ...init,
      ...(signal ? { signal } : {}),
    });
  if (!signal) return legacyGmailRequest(path, init);
  // The SDK's proxy helper drops signals; its fetch adapter preserves
  // cancellation through response headers and body. Writes never use this path.
  return legacyGmailRequestWithSignal(path, init, signal);
}

export async function userMailboxEmail(ownerId: string) {
  return (await requireMailboxOwner(ownerId)).email;
}

export async function ownsMailbox(userId: string): Promise<boolean> {
  return (await mailboxForOwner(userId, true)) !== null;
}

const ownershipChecks = new Map<string, Promise<MailboxContext>>();

export async function requireMailboxOwner(
  userId: string,
): Promise<MailboxContext> {
  const running = ownershipChecks.get(userId);
  if (running) return running;
  const check = verifyMailboxOwner(userId);
  ownershipChecks.set(userId, check);
  try {
    return await check;
  } finally {
    ownershipChecks.delete(userId);
  }
}

async function verifyMailboxOwner(userId: string): Promise<MailboxContext> {
  const mailbox = await mailboxForOwner(userId, true);
  if (!mailbox)
    throw new Error(
      'The connected Gmail account is unavailable for this user.',
    );
  return mailbox;
}

export const newToken = () => randomBytes(24).toString('hex');
export { escapeHtml, extractUrls } from './email-content';
export { mimeMessage } from './mime-message';

export async function safeMailboxOwnership(userId: string): Promise<boolean> {
  try {
    return await ownsMailbox(userId);
  } catch (err) {
    logSafeError(logger, err, 'Could not verify Gmail ownership', 'warn');
    return false;
  }
}
