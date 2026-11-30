import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { Send, X } from 'lucide-react';
import {
  getGetSequenceAnalyticsQueryKey,
  getGetSequenceQueryKey,
  getListSequencesQueryKey,
  useEnrollSequenceContacts,
  useListSequences,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import { MAX_ENROLL } from '@/lib/sequences';
import {
  PUBLISHED_GLYPH_ORIGIN,
  validTrackingOrigin,
} from '@/lib/tracking-origin';

type EnrollBarProps = {
  selected: string[];
  onClear: () => void;
  targetSequenceId?: string;
};

function useContactEnrollment({
  selected,
  onClear,
  targetSequenceId,
}: EnrollBarProps) {
  const qc = useQueryClient();
  const seqs = useListSequences({
    query: { queryKey: getListSequencesQueryKey() },
  });
  const enroll = useEnrollSequenceContacts();
  const [sequenceId, setSequenceId] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const active = (seqs.data?.sequences ?? []).filter(
    (s) =>
      s.status === 'active' &&
      s.canEdit !== false &&
      (!targetSequenceId || s.id === targetSequenceId),
  );
  const candidate = targetSequenceId ?? sequenceId;
  const chosen = active.some((s) => s.id === candidate) ? candidate : '';

  function submit() {
    if (!chosen || !selected.length) return;
    setMsg(null);
    enroll.mutate(
      { id: chosen, data: { contactIds: selected } },
      {
        onSuccess: (r) => {
          setMsg({
            ok: true,
            text: `Enrolled ${r.enrolled}. Skipped ${r.skipped} already enrolled or ineligible.`,
          });
          onClear();
          void qc.invalidateQueries({
            queryKey: getGetSequenceQueryKey(chosen),
          });
          void qc.invalidateQueries({
            queryKey: getGetSequenceAnalyticsQueryKey(chosen),
          });
        },
        onError: (e) => setMsg({ ok: false, text: errorText(e) }),
      },
    );
  }
  return {
    seqs,
    enroll,
    sequenceId,
    setSequenceId,
    msg,
    active,
    chosen,
    submit,
  };
}

function sequencePlaceholder(loading: boolean, failed: boolean, count: number) {
  if (loading) return 'Loading sequences';
  if (failed) return 'Sequences unavailable';
  return count ? 'Choose active sequence' : 'No active sequences';
}

export function ContactEnrollBar(props: EnrollBarProps) {
  const { selected, onClear, targetSequenceId } = props;
  const { seqs, enroll, setSequenceId, msg, active, chosen, submit } =
    useContactEnrollment(props);
  const origin = globalThis.location?.origin ?? '';
  const preview = !validTrackingOrigin(origin, origin);

  return (
    <div
      className="border-b border-border bg-secondary/50 px-3 py-2.5 text-xs"
      data-testid="panel-enroll"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="font-mono"
          data-testid="text-selected-count"
          aria-live="polite"
        >
          {selected.length}/{MAX_ENROLL} selected
        </span>
        {selected.length > 0 && (
          <button
            data-testid="button-clear-selection"
            onClick={onClear}
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3" /> Clear
          </button>
        )}
        <label className="ml-auto flex items-center gap-2">
          <span className="sr-only">Sequence</span>
          <select
            data-testid="select-enroll-sequence"
            value={chosen}
            disabled={!!targetSequenceId || seqs.isLoading || !active.length}
            onChange={(e) => setSequenceId(e.target.value)}
            className="max-w-56 rounded-sm border border-input bg-card px-2 py-1.5 text-xs"
          >
            <option value="">
              {sequencePlaceholder(seqs.isLoading, seqs.isError, active.length)}
            </option>
            {active.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <ContactEnrollAction
          ready={!!chosen && selected.length > 0}
          pending={enroll.isPending}
          preview={preview}
          submit={submit}
        />
      </div>
      <ContactEnrollmentNotice preview={preview} />
      {!seqs.isLoading && !active.length && (
        <p className="mt-1.5 text-muted-foreground">
          Activate a sequence on the{' '}
          <Link href="/sequences" className="text-primary underline">
            Sequences
          </Link>{' '}
          page to enroll contacts.
        </p>
      )}
      <p className="mt-1.5 text-muted-foreground">
        Only enroll people you may contact. Emails send automatically from your
        connected Gmail. New sequence emails include a tracking pixel and
        tracked links; pixel loads and link requests are approximate signals.
      </p>
      {msg && (
        <p
          role={msg.ok ? 'status' : 'alert'}
          data-testid="text-enroll-result"
          className={
            msg.ok
              ? 'mt-1.5 text-[hsl(176_45%_28%)]'
              : 'mt-1.5 text-destructive'
          }
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
function ContactEnrollAction({
  ready,
  pending,
  preview,
  submit,
}: {
  ready: boolean;
  pending: boolean;
  preview: boolean;
  submit: () => void;
}) {
  const disabled = !ready || pending || preview;
  return (
    <button
      data-testid="button-enroll-contacts"
      disabled={disabled}
      aria-describedby={preview ? 'contact-enrollment-preview' : undefined}
      onClick={() => {
        if (!disabled) submit();
      }}
      className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
    >
      <Send className="size-3.5" /> {pending ? 'Enrolling' : 'Enroll contacts'}
    </button>
  );
}
function ContactEnrollmentNotice({ preview }: { preview: boolean }) {
  if (!preview) return null;
  return (
    <p id="contact-enrollment-preview" role="status" className="mt-2">
      Enrollment schedules real emails and is unavailable in Preview.{' '}
      <a
        href={`${PUBLISHED_GLYPH_ORIGIN}/sequences`}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary underline"
      >
        Open published Glyph sequences
      </a>
      . Choose an active sequence you own there; Preview records and selections
      do not transfer.
    </p>
  );
}
