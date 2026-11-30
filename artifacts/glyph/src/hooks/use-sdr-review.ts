import { useState } from 'react';
import {
  useApproveSdrDraft,
  useEnrollSdrDraft,
  usePreviewSdrDraft,
  type SdrEnrollmentResult,
  type SdrOutreachPreview,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import { httpStatus as httpStatusOf } from '@/lib/sdr-outreach';
import type { DraftCtl } from '@/hooks/use-sdr-draft';

/**
 * Preview, approval and enrollment are three separate explicit actions.
 * Nothing here runs on mount; every request follows a click.
 */
export const ENROLL_BLOCKED =
  'Enrollment was not completed by this request. Check the latest draft status and recipients, then try again if it is still approved.';

export function useSdrReview(id: string, ctl: DraftCtl) {
  const [preview, setPreview] = useState<SdrOutreachPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Acknowledgment is bound to one exact preview token and revision.
  const [ackKey, setAckKey] = useState<string | null>(null);
  const [enrollOk, setEnrollOk] = useState(false);
  const [result, setResult] = useState<SdrEnrollmentResult | null>(null);
  const fail = (e: unknown) => {
    if (httpStatusOf(e) === 409) {
      setPreview(null);
      setAckKey(null);
      ctl.refresh();
    }
    setError(errorText(e));
  };
  const failEnroll = (e: unknown) => {
    setEnrollOk(false);
    if (httpStatusOf(e) !== 409) return setError(errorText(e));
    ctl.refresh();
    setError(`${errorText(e)} ${ENROLL_BLOCKED}`);
  };
  const prev = usePreviewSdrDraft({
    mutation: { onSuccess: (p) => setPreview(p), onError: fail },
  });
  const appr = useApproveSdrDraft({
    mutation: {
      onSuccess: (d) => {
        ctl.applied(d);
        setAckKey(null);
      },
      onError: fail,
    },
  });
  const enr = useEnrollSdrDraft({
    mutation: {
      onSuccess: (r) => {
        ctl.applied(r.draft);
        setResult(r);
        setEnrollOk(false);
      },
      onError: failEnroll,
    },
  });
  const d = ctl.d;
  const fresh =
    !!preview && !!d && preview.revision === d.revision && !ctl.dirty;
  const key = fresh ? `${preview.revision}:${preview.previewToken}` : null;
  const approveOk = !!key && ackKey === key;
  return {
    preview: fresh ? preview : null,
    error,
    result,
    approveOk,
    setApproveOk: (v: boolean) => setAckKey(v ? key : null),
    enrollOk,
    setEnrollOk,
    previewing: prev.isPending,
    approving: appr.isPending,
    enrolling: enr.isPending,
    runPreview: (contactId?: string) => {
      if (!d || ctl.dirty) return;
      setError(null);
      prev.mutate({
        id,
        data: contactId
          ? { revision: d.revision, contactId }
          : { revision: d.revision },
      });
    },
    approve: () => {
      if (!d || !fresh || !preview || !approveOk) return;
      setError(null);
      appr.mutate({
        id,
        data: {
          revision: d.revision,
          previewToken: preview.previewToken,
          confirmed: true,
        },
      });
    },
    enroll: () => {
      if (!d || d.status !== 'approved' || !enrollOk) return;
      setError(null);
      enr.mutate({ id, data: { revision: d.revision, confirmed: true } });
    },
  };
}
export type ReviewCtl = ReturnType<typeof useSdrReview>;
