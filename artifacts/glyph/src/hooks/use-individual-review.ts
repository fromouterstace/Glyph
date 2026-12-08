import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetIndividualSequenceQueryKey,
  getListIndividualSequencesQueryKey,
  getListSequenceGroupsQueryKey,
  getListSequencesQueryKey,
  useApproveIndividualSequence,
  useEditIndividualSequence,
  type GetIndividualSequence200,
  type IndividualDraftStep,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import { sameSteps, stepProblem } from '@/lib/individual-sequences';
import { isPreview } from '@/lib/tracking-origin';

function approvalBlocker(v: {
  approved: boolean;
  preview: boolean;
  batchComplete: boolean;
  dirty: boolean;
  consent: boolean;
  stale: boolean;
}): string | null {
  if (v.approved) return null;
  if (v.preview)
    return 'Approval is disabled in Preview. Open published Glyph to approve; you can still edit and save here.';
  if (!v.batchComplete)
    return 'Claude is still submitting this batch. Approval unlocks once the batch is complete.';
  if (v.stale)
    return 'A newer revision was saved. Reload the latest draft before approving.';
  if (v.dirty)
    return 'Save your edits first. Approval applies only to the exact saved revision.';
  if (!v.consent) return 'Confirm permission to email this lead.';
  return null;
}

export function useIndividualReview(data: GetIndividualSequence200) {
  const { draft, batchStatus } = data;
  const cache = useQueryClient();
  const edit = useEditIndividualSequence();
  const approve = useApproveIndividualSequence();
  const preview = isPreview();
  const [steps, setSteps] = useState<IndividualDraftStep[]>(draft.steps);
  const [saved, setSaved] = useState({
    revision: draft.revision,
    steps: draft.steps,
  });
  const [consent, setConsent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const currentDraftId = useRef(draft.id);
  const locallyDirty = !sameSteps(steps, saved.steps);
  const showingLatest = draft.revision > saved.revision && !locallyDirty;
  const visibleSteps = showingLatest ? draft.steps : steps;
  const visibleRevision = showingLatest ? draft.revision : saved.revision;
  const visibleSavedSteps = showingLatest ? draft.steps : saved.steps;
  const dirty = !sameSteps(visibleSteps, visibleSavedSteps);
  const stale = draft.revision > visibleRevision;
  const approved = draft.status === 'approved';
  const busy = edit.isPending || approve.isPending;
  const visibleNote = showingLatest
    ? 'A newer saved revision is now shown.'
    : note;
  const visibleConsent = showingLatest ? false : consent;

  // Background refreshes preserve edits; a different draft resets the session.
  useEffect(() => {
    if (currentDraftId.current !== draft.id) {
      currentDraftId.current = draft.id;
      setSteps(draft.steps);
      setSaved({ revision: draft.revision, steps: draft.steps });
      setConsent(false);
      setProblem(null);
      setNote(null);
    }
  }, [draft]);

  function updateConsent(value: boolean) {
    if (showingLatest) {
      setSaved({ revision: draft.revision, steps: draft.steps });
      setSteps(draft.steps);
    }
    setConsent(value);
  }

  function change(index: number, patch: Partial<IndividualDraftStep>) {
    if (showingLatest)
      setSaved({ revision: draft.revision, steps: draft.steps });
    setSteps((current) =>
      (showingLatest ? draft.steps : current).map((step, stepIndex) =>
        stepIndex === index ? { ...step, ...patch } : step,
      ),
    );
    setConsent(false);
    setNote(null);
  }

  function refreshLists() {
    void cache.invalidateQueries({ queryKey: getListSequenceGroupsQueryKey() });
    void cache.invalidateQueries({ queryKey: getListSequencesQueryKey() });
    void cache.invalidateQueries({
      queryKey: getListIndividualSequencesQueryKey(),
    });
  }

  async function save() {
    const issue = stepProblem(visibleSteps);
    if (issue) return setProblem(issue);
    setProblem(null);
    try {
      const next = await edit.mutateAsync({
        id: draft.id,
        data: { revision: visibleRevision, steps: visibleSteps },
      });
      setSaved({ revision: next.revision, steps: next.steps });
      setSteps(next.steps);
      setConsent(false);
      setNote(`Saved revision ${next.revision}.`);
      cache.setQueryData(
        getGetIndividualSequenceQueryKey(draft.id),
        (old: GetIndividualSequence200 | undefined) =>
          old ? { ...old, draft: next } : old,
      );
      refreshLists();
    } catch (error) {
      setProblem(errorText(error));
    }
  }

  const blocker = approvalBlocker({
    approved,
    preview,
    batchComplete: batchStatus === 'complete',
    dirty,
    consent: visibleConsent,
    stale,
  });

  async function approveSaved() {
    if (blocker) return;
    setProblem(null);
    try {
      const result = await approve.mutateAsync({
        id: draft.id,
        data: { revision: visibleRevision, permissionConfirmed: true },
      });
      cache.setQueryData(
        getGetIndividualSequenceQueryKey(draft.id),
        (old: GetIndividualSequence200 | undefined) =>
          old ? { ...old, draft: result.draft } : old,
      );
      setNote(
        result.alreadyApproved
          ? 'This draft was already approved.'
          : 'Approved and scheduled.',
      );
      refreshLists();
    } catch (error) {
      setProblem(errorText(error));
    }
  }

  return {
    draft,
    batchStatus,
    visibleSteps,
    visibleRevision,
    dirty,
    stale,
    approved,
    busy,
    visibleNote,
    visibleConsent,
    problem,
    edit,
    approve,
    blocker,
    updateConsent,
    change,
    save,
    approveSaved,
  };
}
