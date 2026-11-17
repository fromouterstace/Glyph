import { z } from 'zod';
import type { GlyphMessage, SequenceEnrollment } from '@workspace/db';
import { requireMailboxOwner, userGmailRequest } from './gmail';
import { matchReply } from './reply-matching';
import { recordReplies } from './gmail-replies';

const metadata = z.object({
  id: z.string(),
  internalDate: z.string(),
  labelIds: z.array(z.string()).optional(),
  payload: z.object({
    mimeType: z.string().optional(),
    headers: z.array(z.object({ name: z.string(), value: z.string() })),
  }),
});
const listedMessages = z.object({
  messages: z.array(z.object({ id: z.string() })).optional(),
  nextPageToken: z.string().optional(),
});

/** Fresh, recipient-specific search without the dashboard's 30-day cutoff/cache. */
export async function sequenceReplies(
  enrollment: SequenceEnrollment,
  originals: GlyphMessage[],
) {
  if (!originals.length) return { replied: false, complete: true };
  const ownerId = enrollment.ownerId;
  const mailbox = await requireMailboxOwner(ownerId);
  if (mailbox.email.toLowerCase() !== enrollment.mailboxEmail.toLowerCase())
    return { replied: false, complete: false };
  let pageToken: string | undefined;
  for (let page = 0; page < 2; page++) {
    const query = new URLSearchParams({
      q: `in:anywhere -in:sent -in:drafts from:"${enrollment.contactEmail}" after:${Math.floor(enrollment.createdAt.getTime() / 1000) - 1}`,
      maxResults: '50',
    });
    if (pageToken) query.set('pageToken', pageToken);
    const response = await userGmailRequest(
      ownerId,
      `/messages?${query}`,
      {},
      mailbox.identity,
    );
    if (!response.ok) return { replied: false, complete: false };
    const listed = listedMessages.parse(await response.json());
    for (const { id } of listed.messages ?? []) {
      const parameters = new URLSearchParams({ format: 'metadata' });
      for (const name of [
        'Message-ID',
        'In-Reply-To',
        'References',
        'From',
        'To',
        'Cc',
        'Auto-Submitted',
        'Precedence',
        'X-Autoreply',
        'X-Autorespond',
        'Content-Type',
      ])
        parameters.append('metadataHeaders', name);
      const headers = await userGmailRequest(
        ownerId,
        `/messages/${encodeURIComponent(id)}?${parameters}`,
        {},
        mailbox.identity,
      );
      if (!headers.ok) return { replied: false, complete: false };
      const candidate = metadata.parse(await headers.json());
      if (matchReply(candidate, originals, mailbox.email)) {
        await recordReplies([candidate], originals, mailbox, ownerId);
        return { replied: true, complete: true };
      }
    }
    pageToken = listed.nextPageToken;
    if (!pageToken) return { replied: false, complete: true };
  }
  return { replied: false, complete: false };
}
