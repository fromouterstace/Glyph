import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListIndividualSequencesQueryKey,
  useAppendSignatureToIndividualSequences,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';

export function IndividualBulkSignature() {
  const [confirming, setConfirming] = useState(false);
  const cache = useQueryClient();
  const append = useAppendSignatureToIndividualSequences({
    mutation: {
      onSuccess: async () => {
        setConfirming(false);
        await cache.invalidateQueries({
          predicate: ({ queryKey }) =>
            typeof queryKey[0] === 'string' &&
            queryKey[0].startsWith(getListIndividualSequencesQueryKey()[0]),
        });
      },
    },
  });

  return (
    <section
      className="space-y-2 border border-border bg-card p-4"
      data-testid="individual-bulk-signature"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">
            Add signature to pending drafts
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Appends the exact ending below to every email in pending drafts.
            Existing copy is preserved; approved and archived drafts are
            unchanged. This advances affected revisions but does not approve,
            enroll, or send.
          </p>
          <p className="mt-2 whitespace-pre-line text-xs">
            {'🚀,\nStacy Bradford\nFounding GTM at Frevana'}
          </p>
        </div>
        {!confirming ? (
          <button
            type="button"
            onClick={() => {
              append.reset();
              setConfirming(true);
            }}
            data-testid="button-open-bulk-signature"
            className="border border-border px-3 py-2 text-xs font-medium hover:border-foreground/40"
          >
            Add to all pending emails
          </button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={append.isPending}
              onClick={() => append.mutate({ data: { confirm: true } })}
              data-testid="button-confirm-bulk-signature"
              className="rounded-sm bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            >
              {append.isPending
                ? 'Saving signature…'
                : 'Confirm and update pending emails'}
            </button>
            <button
              type="button"
              disabled={append.isPending}
              onClick={() => setConfirming(false)}
              className="px-3 py-2 text-xs"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
      {append.isError && (
        <p role="alert" className="text-xs text-destructive">
          {errorText(append.error)}
        </p>
      )}
      {append.isSuccess && (
        <p role="status" className="text-xs text-muted-foreground">
          Updated {append.data.updatedEmailCount} email
          {append.data.updatedEmailCount === 1 ? '' : 's'} across{' '}
          {append.data.updatedDraftCount} pending draft
          {append.data.updatedDraftCount === 1 ? '' : 's'}. No emails were
          approved or sent.
        </p>
      )}
    </section>
  );
}
