import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListIndividualSequencesQueryKey,
  useBulkScheduleIndividualSequences,
  type IndividualBulkScheduleInput,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';

const INITIAL_SCHEDULE: IndividualBulkScheduleInput['steps'] = [
  { sendDate: '2026-12-03', sendTime: '07:31' },
  { sendDate: '2026-12-07', sendTime: '07:31' },
  { sendDate: '2026-12-09', sendTime: '07:31' },
];
const field =
  'mt-1 w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

export function IndividualBulkSchedule() {
  const [editing, setEditing] = useState(false);
  const [steps, setSteps] = useState(() =>
    INITIAL_SCHEDULE.map((step) => ({ ...step })),
  );
  const [result, setResult] = useState<number | null>(null);
  const cache = useQueryClient();
  const save = useBulkScheduleIndividualSequences({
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
  const outOfOrder = steps.some(
    (step, index) =>
      index > 0 &&
      `${step.sendDate}T${step.sendTime}` <=
        `${steps[index - 1].sendDate}T${steps[index - 1].sendTime}`,
  );

  return (
    <section className="space-y-2 border border-border bg-card p-4">
      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({ data: { confirm: true, steps } });
          }}
        >
          <div>
            <h2 className="text-sm font-semibold">
              Schedule all pending drafts
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Applies across every queue page in this Glyph environment. It
              changes schedules only, advances each revision, and never approves
              or sends. All pending drafts must have exactly three steps; if any
              lead has an invalid local time, nothing is saved.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {steps.map((step, index) => (
              <fieldset
                key={index}
                className="grid grid-cols-2 gap-2 border border-border p-3"
              >
                <legend className="px-1 text-xs font-semibold">
                  Email {index + 1}
                </legend>
                <label className="text-xs">
                  Local date
                  <input
                    type="date"
                    required
                    value={step.sendDate}
                    disabled={save.isPending}
                    onChange={(event) =>
                      setSteps((current) =>
                        current.map((item, i) =>
                          i === index
                            ? { ...item, sendDate: event.target.value }
                            : item,
                        ),
                      )
                    }
                    data-testid={`bulk-date-${index}`}
                    className={field}
                  />
                </label>
                <label className="text-xs">
                  Local time
                  <input
                    type="time"
                    required
                    value={step.sendTime}
                    disabled={save.isPending}
                    onChange={(event) =>
                      setSteps((current) =>
                        current.map((item, i) =>
                          i === index
                            ? { ...item, sendTime: event.target.value }
                            : item,
                        ),
                      )
                    }
                    data-testid={`bulk-time-${index}`}
                    className={field}
                  />
                </label>
              </fieldset>
            ))}
          </div>
          {outOfOrder && (
            <p role="alert" className="text-xs text-destructive">
              Each email must be scheduled after the previous one.
            </p>
          )}
          {save.isError && (
            <p role="alert" className="text-xs text-destructive">
              {errorText(save.error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={save.isPending || outOfOrder}
              data-testid="button-confirm-bulk-schedule"
              className="rounded-sm bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
            >
              {save.isPending
                ? 'Saving all schedules…'
                : 'Save dates to all pending drafts'}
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
            <h2 className="text-sm font-semibold">
              Bulk schedule pending drafts
            </h2>
            {result !== null && (
              <p role="status" className="mt-1 text-xs text-muted-foreground">
                {result
                  ? `Updated ${result} pending draft schedules. Copy was unchanged; nothing was approved or sent.`
                  : 'No pending drafts were found; nothing was changed.'}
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
            data-testid="button-open-bulk-schedule"
            className="border border-border px-3 py-2 text-xs font-medium hover:border-foreground/40"
          >
            Set dates for all pending
          </button>
        </div>
      )}
    </section>
  );
}
