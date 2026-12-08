import { useState } from 'react';
import {
  useCreateMessage,
  useUpdateMessage,
  useSendMessage,
  type Message,
  type MessageInput,
  type Attachment,
} from '@workspace/api-client-react';
import {
  initialRecipients,
  recipientInput,
  recipientError,
  type RecipientText,
} from '@/lib/composer-recipients';
import { releaseUnusedAttachment } from '@/lib/attachment-lifecycle';
import {
  composerAttachments,
  initialComposerForm,
  messageTooLong,
  type ComposerInsertion,
} from '@/lib/composer-form';
import { useComposerDelivery } from '@/hooks/use-composer-delivery';
import { useComposeFields } from '@/hooks/use-compose-fields';
import { useToast } from '@/hooks/use-toast';
import { errorText, useInvalidateAll } from '@/lib/glyph';

export type ComposeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  message?: Message | null;
  onSaved?: (message: Message) => void;
};

function composerContext(
  message: Message | null | undefined,
  draftId: string | null,
) {
  return {
    reply: message?.isReply,
    title: message?.isReply
      ? 'Reply in conversation'
      : draftId
        ? 'Edit draft'
        : 'New tracked email',
  };
}

export function useComposeSession({
  onOpenChange,
  message,
  onSaved,
}: Pick<ComposeDialogProps, 'onOpenChange' | 'message' | 'onSaved'>) {
  const { toast } = useToast();
  const invalidate = useInvalidateAll();
  const { settings, deliveryIssue, recheckSettings } = useComposerDelivery();
  const create = useCreateMessage();
  const update = useUpdateMessage();
  const send = useSendMessage();
  const [form, setForm] = useState<MessageInput>(() =>
    initialComposerForm(message, settings),
  );
  const [draftId, setDraftId] = useState<string | null>(message?.id ?? null);
  const context = composerContext(message, draftId);
  const [recipients, setRecipients] = useState(() =>
    initialRecipients(message),
  );
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [files, setFiles] = useState<Attachment[]>(() =>
    composerAttachments(message),
  );
  const [uploading, setUploading] = useState(false);
  const [fieldPending, setFieldPending] = useState(false);
  const [removedFiles, setRemovedFiles] = useState<string[]>([]);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarInsertion, setCalendarInsertion] =
    useState<ComposerInsertion | null>(null);

  // One chosen Salesforce record per compose session, shared by subject/body.
  const fields = useComposeFields({
    subject: form.subject,
    reply: context.reply === true,
    setSubject: (value) => set('subject', value),
    onEdit: () => setConfirm(false),
  });

  const changeFiles = (next: Attachment[]) => {
    setRemovedFiles((ids) => [
      ...new Set([
        ...ids,
        ...files
          .filter((file) => !next.some((item) => item.id === file.id))
          .map((file) => file.id),
      ]),
    ]);
    setFiles(next);
    set(
      'attachmentIds',
      next.map((file) => file.id),
    );
    setConfirm(false);
  };

  const set = <K extends keyof MessageInput>(key: K, value: MessageInput[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const setRecipient = (value: string) =>
    setForm((current) => ({
      ...current,
      recipientEmail: value,
      recipientName:
        value.trim().toLowerCase() ===
        current.recipientEmail.trim().toLowerCase()
          ? current.recipientName
          : '',
    }));
  const changeRecipients = (value: RecipientText) => {
    setRecipients(value);
    setRecipient(recipientInput(value).recipientEmail);
    setConfirm(false);
  };
  const valid =
    !recipientError(recipients) &&
    form.subject.trim() &&
    form.body.trim() &&
    !messageTooLong(form);
  const mutating = [create, update, send].some(
    (mutation) => mutation.isPending,
  );
  const busy = [mutating, uploading, fieldPending].some(Boolean);

  async function save(): Promise<Message | null> {
    setErr(null);
    const data = {
      ...form,
      ...recipientInput(recipients),
      recipientName: form.recipientName.trim(),
    };
    try {
      const saved = draftId
        ? await update.mutateAsync({ id: draftId, data })
        : await create.mutateAsync({ data });
      setDraftId(saved.id);
      for (const id of removedFiles) {
        if (!(await releaseUnusedAttachment(id)))
          toast({
            title: 'Draft saved; unused file cleanup could not finish',
            description:
              'The file remains private. It is not attached to this draft.',
          });
      }
      setRemovedFiles([]);
      invalidate();
      onSaved?.(saved);
      return saved;
    } catch (error) {
      setErr(errorText(error));
      return null;
    }
  }

  async function saveOnly() {
    const saved = await save();
    if (saved) {
      toast({ title: 'Draft saved', description: saved.subject });
      onOpenChange(false);
    }
  }

  async function saveThenConfirm() {
    if (deliveryIssue) return;
    const saved = await save();
    if (saved) setConfirm(true);
  }

  async function doSend() {
    if (!draftId || deliveryIssue) return;
    try {
      const sent = await send.mutateAsync({ id: draftId });
      invalidate();
      setConfirm(false);
      onOpenChange(false);
      onSaved?.(sent);
      toast({
        title:
          sent.status === 'sent'
            ? 'Sent through Gmail'
            : `Status: ${sent.status}`,
        description: `${sent.recipientEmail} · ${sent.subject}`,
      });
    } catch (error) {
      setConfirm(false);
      setErr(errorText(error));
      invalidate();
    }
  }

  return {
    context,
    form,
    setForm,
    set,
    recipients,
    changeRecipients,
    confirm,
    setConfirm,
    err,
    files,
    changeFiles,
    setUploading,
    setErr,
    setFieldPending,
    calendarOpen,
    setCalendarOpen,
    calendarInsertion,
    setCalendarInsertion,
    fields,
    deliveryIssue,
    recheckSettings,
    mutating,
    uploading,
    valid,
    busy,
    create,
    update,
    send,
    saveOnly,
    saveThenConfirm,
    doSend,
  };
}
