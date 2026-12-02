import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListIndividualSequencesQueryKey,
  useBulkScheduleIndividualStepTwo,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';

const field =
  'mt-1 w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

export function IndividualStepTwoSchedule() {
  const [editing, setEditing] = useState(false);
  const [sendDate, setSendDate] = useState('2026-12-07');
  const [result, setResult] = useState<number | null>(null);
  const cache = useQueryClient();
  const save = useBulkScheduleIndividualStepTwo({
    mutation: {
      onSuccess: async (response) => {
        setResult(response.updatedCount);
        setEditing(false);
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
      data-testid="section-step-two-schedule"
    >
      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({ data: { confirm: true, sendDate } });
          }}
        >
          <div>
            <h2 className="text-sm font-semibold">
              Set every pending step 2 date
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Only step 2 dates change. Each lead keeps its existing local send
              time, and steps 1 and 3 remain unchanged. This updates pending
              drafts across every queue page, advances revisions, and never
              approves or sends. If any schedule would be invalid, nothing is
              saved.
            </p>
          </div>
          <label className="block max-w-xs text-xs">
            Local send date
            <input
              type="date"
              required
              value={sendDate}
              disabled={save.isPending}
              onChange={(event) => setSendDate(event.target.value)}
              data-testid="step-two-date"
              className={field}
            />
          </label>
          {save.isError && (
            <p role="alert" className="text-xs text-destructive">
              {errorText(save.error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={save.isPending || !sendDate}
              data-testid="button-confirm-step-two-schedule"
              className="rounded-sm bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            >
              {save.isPending ? 'Saving step 2 dates…' : 'Save step 2 date'}
            </button>
            <button
              type="button"
              disabled={save.isPending}
              onClick={() => setEditing(false)}
              className="px-3 py-2 text-xs"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Bulk schedule step 2</h2>
            {result !== null && (
              <p role="status" className="mt-1 text-xs text-muted-foreground">
                {result
                  ? `Updated step 2 dates on ${result} pending drafts. Other dates were unchanged; nothing was approved or sent.`
                  : 'No pending three-step drafts were found; nothing was changed.'}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              save.reset();
              setResult(null);
              setEditing(true);
            }}
            data-testid="button-open-step-two-schedule"
            className="border border-border px-3 py-2 text-xs font-medium hover:border-foreground/40"
          >
            Set step 2 date for all pending
          </button>
        </div>
      )}
    </section>
  );
}
