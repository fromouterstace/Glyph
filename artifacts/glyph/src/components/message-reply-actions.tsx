import { useState } from 'react';
import { useLocation } from 'wouter';
import { useCreateReplyDraft, type Message } from '@workspace/api-client-react';
import { DeferredComposeDialog } from '@/components/deferred-compose-dialog';
import { errorText, useInvalidateAll, useSession } from '@/lib/glyph';

/** Reply targets are resolved by the server, never copied from visible Bcc data. */
export function MessageReplyActions({
  message,
  onDraft,
}: {
  message: Message;
  onDraft: (draft: Message) => void;
}) {
  const { isSignedIn } = useSession();
  const create = useCreateReplyDraft();
  const invalidate = useInvalidateAll();
  const [error, setError] = useState<string | null>(null);
  if (!isSignedIn || message.status !== 'sent') return null;

  async function reply(replyAll: boolean) {
    setError(null);
    try {
      const result = await create.mutateAsync({
        id: message.id,
        data: { replyAll },
      });
      onDraft(result);
      invalidate();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-2">
        {[false, true].map((all) => (
          <button
            key={String(all)}
            type="button"
            disabled={create.isPending}
            data-testid={`button-reply${all ? '-all' : ''}-${message.id}`}
            className="rounded-sm border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-40"
            onClick={() => void reply(all)}
          >
            {all ? 'Reply all' : 'Reply'}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Lives above individual entries so polling/pagination cannot discard edits. */
export function ReplyDraftComposer({
  draft,
  onDraftChange,
}: {
  draft: Message | null;
  onDraftChange: (draft: Message | null) => void;
}) {
  const [, setLocation] = useLocation();
  if (!draft) return null;
  return (
    <DeferredComposeDialog
      open={Boolean(draft)}
      message={draft}
      onSaved={onDraftChange}
      onOpenChange={(open) => {
        if (!open && draft) {
          setLocation(`/emails/${draft.id}`);
          onDraftChange(null);
        }
      }}
    />
  );
}
