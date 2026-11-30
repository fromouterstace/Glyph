import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useArchiveUnapprovedIndividualSequences,
  getListIndividualSequencesQueryKey,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';

export function IndividualArchive({ onArchived }: { onArchived: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const cache = useQueryClient();
  const archive = useArchiveUnapprovedIndividualSequences({
    mutation: {
      onSuccess: async (result) => {
        setCount(result.archivedCount);
        setConfirming(false);
        onArchived();
        await cache.invalidateQueries({
          predicate: ({ queryKey }) =>
            typeof queryKey[0] === 'string' &&
            queryKey[0].startsWith(getListIndividualSequencesQueryKey()[0]),
        });
      },
    },
  });
  return (
    <section className="space-y-2 text-sm">
      {confirming ? (
        <div className="space-y-3 border border-border bg-card p-4">
          <p>
            Archive all your unapproved individual drafts in this environment?
            Their copy is retained but cannot be edited, approved or sent.
            Approved sequences and sent emails are unchanged. Unsent review
            alerts for these batches will be suppressed.
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              disabled={archive.isPending}
              onClick={() => archive.mutate({ data: { confirm: true } })}
              className="border border-border px-3 py-2 disabled:opacity-50"
              data-testid="button-confirm-archive-individual"
            >
              {archive.isPending ? 'Archiving…' : 'Archive unapproved drafts'}
            </button>
            <button
              type="button"
              disabled={archive.isPending}
              onClick={() => setConfirming(false)}
              className="px-3 py-2"
            >
              Keep drafts
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            archive.reset();
            setCount(null);
            setConfirming(true);
          }}
          className="border border-border px-3 py-2 text-xs"
          data-testid="button-archive-individual"
        >
          Archive all unapproved drafts
        </button>
      )}
      {count !== null && (
        <p role="status">
          Archived {count} unapproved drafts in this environment. Approved
          sequences and sent emails were not changed.
        </p>
      )}
      {archive.isError && (
        <p role="alert" className="text-destructive">
          {errorText(archive.error)}
        </p>
      )}
    </section>
  );
}
