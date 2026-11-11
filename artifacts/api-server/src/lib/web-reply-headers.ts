import { mailboxAddresses } from './native-verification';
import { conversationEvidence } from './conversation-evidence';
import { headerValue, type MessageHeaders } from './reply-matching';

export function replyEnvelope(
  headers: MessageHeaders,
  mailbox: string,
  replyAll: boolean,
) {
  const evidence = conversationEvidence(headers);
  if (!evidence.rfcMessageId || !evidence.senderEmail)
    throw new Error(
      'The original message has no verified sender or message ID.',
    );
  const self = mailbox.toLowerCase();
  const addresses = (name: string) =>
    mailboxAddresses(headerValue(headers, name)).map((e) => e.toLowerCase());
  const originalTo = addresses('to');
  const originalCc = addresses('cc');
  const outgoing = evidence.senderEmail.toLowerCase() === self;
  const target = outgoing
    ? originalTo.some((e) => e !== self)
      ? originalTo
      : originalCc
    : addresses('reply-to').length
      ? addresses('reply-to')
      : [evidence.senderEmail.toLowerCase()];
  const toEmails = [...new Set(target.filter((e) => e !== self))];
  if (!replyAll && toEmails.length > 1) toEmails.splice(1);
  const ccEmails = replyAll
    ? [...new Set([...originalTo, ...originalCc])].filter(
        (e) => e !== self && !toEmails.includes(e),
      )
    : [];
  if (!toEmails.length || toEmails.length + ccEmails.length > 100)
    throw new Error(
      'No safe reply recipient was found. Open this email in Gmail.',
    );
  return {
    toEmails,
    ccEmails,
    bccEmails: [],
    referenceIds: [...evidence.referenceIds, evidence.rfcMessageId].slice(-100),
    parentRfcId: evidence.rfcMessageId,
  };
}

export function replySubject(subject: string) {
  const result = /^re\s*:/i.test(subject) ? subject : `Re: ${subject}`;
  if (result.length > 200)
    throw new Error(
      'This subject is too long for a web reply. Reply in Gmail to preserve its thread.',
    );
  return result;
}
