import type {
  Message,
  MessageInput,
  SettingsInput,
} from '@workspace/api-client-react';

export type ComposerInsertion = {
  id: string;
  text: string;
  introduction?: string;
  links?: { label: string; url: string }[];
  closing?: string;
};

export function messageTooLong(form: MessageInput) {
  return form.body.length > 50000 || (form.bodyHtml?.length ?? 0) > 50000;
}

export function composerAttachments(message?: Message | null) {
  return message?.attachments ?? [];
}

export function initialComposerForm(
  message: Message | null | undefined,
  settings?: SettingsInput,
): MessageInput {
  if (message)
    return {
      recipientEmail: message.recipientEmail,
      recipientName: message.recipientName,
      subject: message.subject,
      body: message.body,
      bodyHtml: message.bodyHtml ?? null,
      attachmentIds: (message.attachments ?? []).map((file) => file.id),
      trackOpens: message.trackOpens,
      trackClicks: message.trackClicks,
    };
  return {
    recipientEmail: '',
    recipientName: '',
    subject: '',
    body: '',
    bodyHtml: null,
    attachmentIds: [],
    trackOpens: settings?.defaultTrackOpens ?? true,
    trackClicks: settings?.defaultTrackClicks ?? true,
  };
}
