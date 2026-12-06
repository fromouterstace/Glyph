import { useMemo, useState } from 'react';
import { useUser } from '@clerk/react';
import type { SequenceStepInput } from '@workspace/api-client-react';
import type { DraftImportFile } from '@/lib/individual-draft-import';
import { blankStep, parseSteps, type StepDraft } from '@/lib/sequences';
import { validTrackingOrigin } from '@/lib/tracking-origin';
import { useSequenceWizardLeads } from '@/hooks/use-sequence-wizard-leads';
import {
  useIndividualDraftCsv,
  wizardErrorMessage,
} from '@/hooks/use-individual-draft-csv';

export type CreationMode = 'group' | 'individual';
export type WizardStep = 1 | 2 | 3;

export type SequenceCreationActions = {
  onPrepareGroup: (input: {
    name: string;
    steps: SequenceStepInput[];
  }) => Promise<string>;
  onEnrollGroup: (input: {
    sequenceId: string;
    organizationId: string;
    leadIds: string[];
  }) => Promise<void>;
  onStageIndividual: (input: {
    name: string;
    organizationId: string;
    leadIds: string[];
    file: DraftImportFile;
  }) => Promise<void>;
};

function isPreviewOrigin() {
  const origin = globalThis.location?.origin ?? '';
  return !validTrackingOrigin(origin, origin);
}

const MAX_LEADS: Record<CreationMode, number> = { group: 50, individual: 200 };

const LIMIT_NOTES: Record<CreationMode, string> = {
  group: 'group sequences allow up to 50',
  individual: 'individualized cohorts allow up to 200',
};

function reviewGate(input: {
  preview: boolean;
  preparedSequenceId: string;
  previewReady: boolean;
  permissionConfirmed: boolean;
}) {
  return (
    !input.preview &&
    !!input.preparedSequenceId &&
    input.previewReady &&
    input.permissionConfirmed
  );
}

function wizardGates(input: {
  idle: boolean;
  preview: boolean;
  mode: CreationMode;
  sequenceName: string;
  organizationId: string;
  selectedCount: number;
  csvExact: boolean;
  stepsValid: boolean;
  preparedSequenceId: string;
  previewReady: boolean;
  permissionConfirmed: boolean;
}) {
  const audienceReady =
    !!input.sequenceName && !!input.organizationId && input.selectedCount > 0;
  const ready = input.idle && audienceReady;
  const reviewReady = reviewGate(input);
  return {
    audienceReady,
    canStageIndividual: ready && input.mode === 'individual' && input.csvExact,
    canPrepareGroup: ready && input.mode === 'group' && input.stepsValid,
    canEnrollGroup: input.idle && reviewReady && input.selectedCount > 0,
  };
}

function useSubmission() {
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);
  const [successNote, setSuccessNote] = useState('');
  async function run(
    task: () => Promise<void>,
    describeError = wizardErrorMessage,
  ) {
    setSubmitError(null);
    setSubmitting(true);
    try {
      await task();
    } catch (error) {
      setSubmitError(describeError(error));
    } finally {
      setSubmitting(false);
    }
  }
  return {
    submitting,
    submitError,
    setSubmitError,
    complete,
    setComplete,
    successNote,
    setSuccessNote,
    run,
  };
}

export function useSequenceCreationWizard(actions: SequenceCreationActions) {
  const { user } = useUser();
  const userId = user?.id ?? '';
  const [mode, setMode] = useState<CreationMode>('group');
  const [step, setStep] = useState<WizardStep>(1);
  const [sequenceNameInput, setSequenceNameInput] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [steps, setSteps] = useState<StepDraft[]>([blankStep(true)]);
  const [permissionConfirmed, setPermissionConfirmed] = useState(false);
  const [preparedSequenceId, setPreparedSequenceId] = useState('');
  const [previewReady, setPreviewReady] = useState(false);
  const [selectionMessage, setSelectionMessage] = useState('');
  const maxLeads = MAX_LEADS[mode];
  const leads = useSequenceWizardLeads(userId, maxLeads);
  const { organizationId, selectedIds } = leads;
  const csv = useIndividualDraftCsv(organizationId, selectedIds);
  const submission = useSubmission();
  const { complete, setSubmitError, run, setSuccessNote, setComplete } =
    submission;
  const sequenceName = sequenceNameInput.trim();
  const nameError =
    nameTouched && !sequenceName ? 'Enter a name for this sequence.' : null;
  const parsedSteps = useMemo(() => parseSteps(steps), [steps]);
  const busy = submission.submitting || csv.parsingCsv;
  const idle = !busy && !complete;
  const preview = isPreviewOrigin();
  const { audienceReady, canStageIndividual, canPrepareGroup, canEnrollGroup } =
    wizardGates({
      idle,
      preview,
      mode,
      sequenceName,
      organizationId,
      selectedCount: selectedIds.length,
      csvExact: !!csv.csvFile && !!csv.csvMatch?.exact,
      stepsValid: !!parsedSteps.steps && !parsedSteps.problem,
      preparedSequenceId,
      previewReady,
      permissionConfirmed,
    });

  function changeMode(nextMode: CreationMode) {
    if (!idle) return;
    if (nextMode !== mode && selectedIds.length) {
      leads.clearSelection();
      setSelectionMessage(
        `Lead selection cleared because ${LIMIT_NOTES[nextMode]} Leads.`,
      );
    }
    setMode(nextMode);
    csv.resetCsv();
    setPermissionConfirmed(false);
    setPreviewReady(false);
  }

  function toggleLead(id: string) {
    if (busy) return;
    if (leads.toggleLead(id)) setSubmitError(null);
  }

  function selectEligiblePage() {
    leads.selectEligiblePage();
    setSubmitError(null);
  }

  function searchLeads(event: Parameters<typeof leads.searchLeads>[0]) {
    if (busy) {
      event.preventDefault();
      return;
    }
    leads.searchLeads(event);
    setSelectionMessage('');
    setSubmitError(null);
  }

  async function stageIndividual() {
    if (!canStageIndividual || !csv.csvFile) return;
    const file = csv.csvFile;
    await run(async () => {
      await actions.onStageIndividual({
        name: sequenceName,
        organizationId,
        leadIds: selectedIds,
        file,
      });
      setSuccessNote(
        'Individualized drafts are staged. Reviewer approval is still required before enrollment or sending.',
      );
      setComplete(true);
    });
  }

  async function prepareGroup() {
    if (!canPrepareGroup || !parsedSteps.steps) return;
    const groupSteps = parsedSteps.steps;
    await run(async () => {
      const id = await actions.onPrepareGroup({
        name: sequenceName,
        steps: groupSteps,
      });
      setPreparedSequenceId(id);
      setPreviewReady(false);
      setPermissionConfirmed(false);
      setStep(3);
      setSuccessNote(
        'Saved paused. No Leads are enrolled or emails scheduled yet.',
      );
    });
  }

  async function enrollGroup() {
    if (!canEnrollGroup) return;
    await run(
      async () => {
        await actions.onEnrollGroup({
          sequenceId: preparedSequenceId,
          organizationId,
          leadIds: selectedIds,
        });
        setSuccessNote(
          'The reviewed shared sequence is active and the selected Leads were submitted for enrollment.',
        );
        setComplete(true);
      },
      (error) =>
        `${wizardErrorMessage(error)} Inspect the sequence before deliberately retrying; the server may have completed part of the request.`,
    );
  }

  function continueToCopy() {
    if (!audienceReady || busy) return;
    setStep(2);
    setSubmitError(null);
  }

  function backToSelection() {
    if (busy || step === 3) return;
    setStep(1);
    setSubmitError(null);
  }

  return {
    mode,
    step,
    sequenceName,
    sequenceNameInput,
    setSequenceNameInput,
    setNameTouched,
    nameError,
    steps,
    setSteps,
    parsedSteps,
    permissionConfirmed,
    setPermissionConfirmed,
    preparedSequenceId,
    previewReady,
    setPreviewReady,
    selectionMessage,
    maxLeads,
    leads,
    csv,
    submission,
    busy,
    preview,
    audienceReady,
    canStageIndividual,
    canPrepareGroup,
    canEnrollGroup,
    changeMode,
    toggleLead,
    selectEligiblePage,
    searchLeads,
    stageIndividual,
    prepareGroup,
    enrollGroup,
    continueToCopy,
    backToSelection,
  };
}

export type SequenceCreationWizardState = ReturnType<
  typeof useSequenceCreationWizard
>;
