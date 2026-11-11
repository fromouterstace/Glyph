import { headerValue, messageIds, type MessageHeaders } from './reply-matching';
import { mailboxAddresses } from './native-verification';

/** RFC IDs are case sensitive. Subject similarity is never grouping evidence. */
export function conversationEvidence(headers: MessageHeaders) {
  const own = messageIds(headerValue(headers, 'message-id'));
  const references = [
    ...new Set([
      ...messageIds(headerValue(headers, 'references')),
      ...messageIds(headerValue(headers, 'in-reply-to')),
    ]),
  ]
    .filter((id) => id !== own[0] && id.length <= 998)
    .slice(-100);
  const from = mailboxAddresses(headerValue(headers, 'from'));
  return {
    rfcMessageId: own.length === 1 ? own[0] : null,
    referenceIds: references,
    senderEmail: from.length === 1 ? from[0] : '',
  };
}
