import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useUser } from '@clerk/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileUp,
  Link as LinkIcon,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Link } from 'wouter';
import {
  getGetSystemAccessQueryKey,
  getListSalesforceLeadsQueryKey,
  useGetSystemAccess,
  useListSalesforceLeads,
  type SalesforceLead,
  type SequenceStepInput,
} from '@workspace/api-client-react';
import { SequenceStepsEditor } from '@/components/sequence-steps-editor';
import { SalesforceCopyPreview } from '@/components/salesforce-copy-preview';
import { parseDraftCsv } from '@/lib/individual-draft-csv';
import type { DraftImportFile } from '@/lib/individual-draft-import';
import { blankStep, parseSteps, type StepDraft } from '@/lib/sequences';

type CreationMode = 'group' | 'individual';

export type SequenceCreationWizardProps = {
  onCancel: () => void;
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

type Selection = {
  userId: string;
  organizationId: string;
  ids: string[];
  leadsById: Record<string, SalesforceLead>;
};

const normalizedId = (id: string) => id.trim().slice(0, 15);
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Please try again.';

export function SequenceCreationWizard({
  onCancel,
  onPrepareGroup,
  onEnrollGroup,
  onStageIndividual,
}: SequenceCreationWizardProps) {
  const { user } = useUser();
  const userId = user?.id ?? '';
  const [mode, setMode] = useState<CreationMode>('group');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [sequenceNameInput, setSequenceNameInput] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState<{ search: string; after?: string }>({ search: '' });
  const [selection, setSelection] = useState<Selection>({
    userId: '',
    organizationId: '',
    ids: [],
    leadsById: {},
  });
  const [steps, setSteps] = useState<StepDraft[]>([blankStep(true)]);
  const [permissionConfirmed, setPermissionConfirmed] = useState(false);
  const [preparedSequenceId, setPreparedSequenceId] = useState('');
  const [previewReady, setPreviewReady] = useState(false);
  const [selectionMessage, setSelectionMessage] = useState('');
  const [csvFile, setCsvFile] = useState<DraftImportFile | null>(null);
  const [csvName, setCsvName] = useState('');
  const [csvError, setCsvError] = useState<string | null>(null);
  const [parsingCsv, setParsingCsv] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);
  const [successNote, setSuccessNote] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const priorScope = useRef('');

  const access = useGetSystemAccess({
    query: {
      queryKey: [...getGetSystemAccessQueryKey(), userId],
      enabled: !!userId,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
  const admin =
    !!access.data?.isSystemAdmin && !access.isPending && !access.isError;
  const leads = useListSalesforceLeads(page, {
    query: {
      queryKey: [...getListSalesforceLeadsQueryKey(page), userId],
      enabled: admin,
      retry: false,
      refetchOnWindowFocus: false,
    },
  });
  const organizationId =
    leads.data?.organizationId ?? selection.organizationId ?? '';
  const maxLeads = mode === 'group' ? 50 : 200;
  const selectedIds =
    selection.userId === userId &&
    selection.organizationId === organizationId &&
    !!organizationId
      ? selection.ids
      : [];
  const selectedLeads = selectedIds
    .map((id) => selection.leadsById[id])
    .filter((lead): lead is SalesforceLead => !!lead);
  const eligibleOnPage = useMemo(
    () => (leads.data?.leads ?? []).filter((lead) => !lead.disabledReason),
    [leads.data?.leads],
  );

  useEffect(() => {
    const scope = `${userId}:${organizationId}`;
    if (
      priorScope.current &&
      userId &&
      organizationId &&
      scope !== priorScope.current
    ) {
      setSelection({ userId, organizationId, ids: [], leadsById: {} });
    }
    if (userId && organizationId) priorScope.current = scope;
  }, [userId, organizationId]);

  const csvMatch = useMemo(() => {
    if (!csvFile) return null;
    const rowIds = csvFile.drafts.map((draft) => normalizedId(draft.leadId));
    const selected = selectedIds.map(normalizedId);
    const rowSet = new Set(rowIds);
    const selectedSet = new Set(selected);
    return {
      duplicateCount: rowIds.length - rowSet.size,
      missing: selected.filter((id) => !rowSet.has(id)),
      extra: rowIds.filter((id) => !selectedSet.has(id)),
      exact:
        rowIds.length === selected.length &&
        rowSet.size === rowIds.length &&
        selectedSet.size === selected.length &&
        selected.every((id) => rowSet.has(id)),
      count: rowIds.length,
    };
  }, [csvFile, selectedIds]);

  const sequenceName = sequenceNameInput.trim();
  const nameError =
    nameTouched && !sequenceName ? 'Enter a name for this sequence.' : null;
  const parsedSteps = useMemo(() => parseSteps(steps), [steps]);
  const busy = submitting || parsingCsv;

  function changeMode(nextMode: CreationMode) {
    if (busy || complete) return;
    if (nextMode !== mode && selectedIds.length) {
      setSelection({ userId, organizationId, ids: [], leadsById: {} });
      setSelectionMessage(
        `Lead selection cleared because ${nextMode === 'group' ? 'group sequences allow up to 50' : 'individualized cohorts allow up to 200'} Leads.`,
      );
    }
    setMode(nextMode);
    setCsvFile(null);
    setCsvName('');
    setCsvError(null);
    setPermissionConfirmed(false);
    setPreviewReady(false);
  }

  function toggleLead(id: string) {
    if (!organizationId || !userId || busy) return;
    const alreadySelected = selectedIds.includes(id);
    if (!alreadySelected && selectedIds.length >= maxLeads) return;
    const nextIds = alreadySelected
      ? selectedIds.filter((value) => value !== id)
      : [...selectedIds, id];
    const leadsById = { ...selection.leadsById };
    const lead = leads.data?.leads.find((item) => item.id === id);
    if (alreadySelected) delete leadsById[id];
    else if (lead) leadsById[id] = lead;
    setSelection({ userId, organizationId, ids: nextIds, leadsById });
    setSubmitError(null);
  }

  function selectEligiblePage() {
    const nextIds = [...new Set([...selectedIds, ...eligibleOnPage.map((lead) => lead.id)])].slice(
      0,
      maxLeads,
    );
    const leadsById = { ...selection.leadsById };
    for (const lead of eligibleOnPage) {
      if (nextIds.includes(lead.id)) leadsById[lead.id] = lead;
    }
    setSelection({ userId, organizationId, ids: nextIds, leadsById });
    setSubmitError(null);
  }

  function searchLeads(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const search = searchText.trim();
    setSelection({ userId, organizationId: '', ids: [], leadsById: {} });
    setSelectionMessage('');
    setPage({ search });
    setSubmitError(null);
  }

  async function loadCsv(file?: File) {
    setCsvFile(null);
    setCsvError(null);
    setCsvName('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setCsvError('Choose a CSV file to stage individualized drafts.');
      if (fileInput.current) fileInput.current.value = '';
      return;
    }
    setParsingCsv(true);
    try {
      const raw = await file.text();
      const parsed = await parseDraftCsv(raw, async () => organizationId);
      if (parsed.organizationId !== organizationId) {
        throw new Error('This CSV belongs to a different Salesforce organization.');
      }
      setCsvFile(parsed);
      setCsvName(file.name);
    } catch (error) {
      setCsvError(errorMessage(error));
    } finally {
      setParsingCsv(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function stageIndividual() {
    if (busy || complete || !sequenceName || !organizationId || !selectedIds.length) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      if (mode !== 'individual' || !csvFile || !csvMatch?.exact) return;
      await onStageIndividual({
        name: sequenceName,
        organizationId,
        leadIds: selectedIds,
        file: csvFile,
      });
      setSuccessNote(
        'Individualized drafts are staged. Reviewer approval is still required before enrollment or sending.',
      );
      setComplete(true);
    } catch (error) {
      setSubmitError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function prepareGroup() {
    if (
      busy ||
      complete ||
      mode !== 'group' ||
      !sequenceName ||
      !organizationId ||
      !selectedIds.length ||
      parsedSteps.problem ||
      !parsedSteps.steps
    )
      return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      const id = await onPrepareGroup({
        name: sequenceName,
        steps: parsedSteps.steps,
      });
      setPreparedSequenceId(id);
      setPreviewReady(false);
      setPermissionConfirmed(false);
      setStep(3);
      setSuccessNote('Saved paused. No Leads are enrolled or emails scheduled yet.');
    } catch (error) {
      setSubmitError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function enrollGroup() {
    if (
      busy ||
      complete ||
      !preparedSequenceId ||
      !previewReady ||
      !permissionConfirmed
    )
      return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      await onEnrollGroup({
        sequenceId: preparedSequenceId,
        organizationId,
        leadIds: selectedIds,
      });
      setSuccessNote(
        'The reviewed shared sequence is active and the selected Leads were submitted for enrollment.',
      );
      setComplete(true);
    } catch (error) {
      setSubmitError(
        `${errorMessage(error)} Inspect the sequence before deliberately retrying; the server may have completed part of the request.`,
      );
    } finally {
      setSubmitting(false);
    }
  }

  function continueToCopy() {
    if (!sequenceName || !organizationId || selectedIds.length === 0 || busy) return;
    setStep(2);
    setSubmitError(null);
  }

  function backToSelection() {
    if (busy || step === 3) return;
    setStep(1);
    setSubmitError(null);
  }

  const queryPending = leads.isPending || leads.isFetching;
  const resultsReady = admin && !!leads.data && !leads.isError;
  const canSubmit =
    !busy &&
    !complete &&
    !!sequenceName &&
    !!organizationId &&
    selectedIds.length > 0 &&
    mode === 'individual' && !!csvFile && !!csvMatch?.exact;
  const canPrepareGroup =
    !busy &&
    !complete &&
    mode === 'group' &&
    !!sequenceName &&
    !!organizationId &&
    !!selectedIds.length &&
    !!parsedSteps.steps &&
    !parsedSteps.problem;
  const canEnrollGroup =
    !busy &&
    !complete &&
    !!preparedSequenceId &&
    previewReady &&
    permissionConfirmed &&
    !!selectedIds.length;

  return (
    <section
      className="mx-auto w-full max-w-5xl space-y-5 pb-8"
      data-testid="sequence-creation-wizard"
    >
      <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
            Sequence setup
          </p>
          <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight">
            {complete ? 'Sequence ready' : 'Create a sequence'}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            {complete
              ? successNote
              : 'Choose the audience first, then add the copy. Your selection stays with you while you browse Salesforce results.'}
          </p>
        </div>
        {!complete && (
          <div
            className="flex items-center gap-2 text-xs font-medium text-muted-foreground"
            data-testid="status-wizard-progress"
            aria-label={`Step ${Math.min(step, mode === 'group' ? 3 : 2)} of ${mode === 'group' ? 3 : 2}`}
          >
            <span className={`flex size-7 items-center justify-center rounded-full ${step === 1 ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground'}`}>
              {step > 1 ? <Check className="size-3.5" /> : '1'}
            </span>
            <span className={step === 1 ? 'text-foreground' : ''}>Audience</span>
            <span className="h-px w-6 bg-border" />
            <span className={`flex size-7 items-center justify-center rounded-full ${step === 2 ? 'bg-primary text-primary-foreground' : step > 2 ? 'bg-accent text-accent-foreground' : 'bg-secondary text-muted-foreground'}`}>
              {step > 2 ? <Check className="size-3.5" /> : '2'}
            </span>
            <span className={step === 2 ? 'text-foreground' : ''}>{mode === 'group' ? 'Copy' : 'Copy'}</span>
            {mode === 'group' && (
              <>
                <span className="h-px w-6 bg-border" />
                <span className={`flex size-7 items-center justify-center rounded-full ${step === 3 ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'}`}>
                  3
                </span>
                <span className={step === 3 ? 'text-foreground' : ''}>Review</span>
              </>
            )}
          </div>
        )}
      </header>

      {complete ? (
        <div
          role="status"
          className="flex gap-3 border border-accent-border bg-accent/45 p-5"
          data-testid="status-sequence-created"
        >
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Check className="size-4" />
          </span>
          <div className="space-y-1">
            <h2 className="font-semibold">{sequenceName}</h2>
            <p className="text-sm text-muted-foreground">{successNote}</p>
            {mode === 'individual' && (
              <p className="pt-1 text-sm font-medium text-foreground">
                No individual enrollment or sending has started.
              </p>
            )}
            {mode === 'individual' ? (
              <Link
                href="/sequences/individual"
                className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary underline underline-offset-4"
              >
                Open review queue <LinkIcon className="size-3.5" />
              </Link>
            ) : preparedSequenceId ? (
              <Link
                href={`/sequences/${preparedSequenceId}`}
                className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary underline underline-offset-4"
              >
                Open sequence <LinkIcon className="size-3.5" />
              </Link>
            ) : null}
          </div>
        </div>
      ) : step === 1 ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div className="space-y-5">
            <section className="border border-border bg-card p-4 sm:p-5" data-testid="section-sequence-details">
              <div className="mb-4 flex items-start gap-3">
                <span className="flex size-8 items-center justify-center rounded-sm bg-secondary text-secondary-foreground">
                  <Users className="size-4" />
                </span>
                <div>
                  <h2 className="font-semibold">Sequence details</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Name this cohort and choose how its copy will be managed.
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                <label htmlFor="sequence-name" className="text-sm font-medium">
                  Sequence name
                </label>
                <input
                  id="sequence-name"
                  value={sequenceNameInput}
                  onChange={(event) => setSequenceNameInput(event.target.value)}
                  onBlur={() => setNameTouched(true)}
                  maxLength={120}
                  disabled={busy}
                  placeholder="For example, Q3 operations leaders"
                  data-testid="input-sequence-name"
                  aria-invalid={!!nameError}
                  aria-describedby={nameError ? 'sequence-name-error' : undefined}
                  className="h-10 w-full rounded-sm border border-input bg-background px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                />
                {nameError && (
                  <p id="sequence-name-error" className="text-xs text-destructive" data-testid="status-sequence-name-error">
                    {nameError}
                  </p>
                )}
              </div>

              <fieldset className="mt-5 space-y-2" disabled={busy}>
                <legend className="mb-2 text-sm font-medium">Sequence type</legend>
                <label
                  className={`flex cursor-pointer gap-3 border p-3 transition ${mode === 'group' ? 'border-primary bg-primary/[0.045]' : 'border-border hover:bg-secondary/40'}`}
                  data-testid="option-group-sequence"
                >
                  <input
                    type="radio"
                    name="sequence-mode"
                    value="group"
                    checked={mode === 'group'}
                    onChange={() => changeMode('group')}
                    data-testid="radio-sequence-group"
                    className="mt-1 accent-primary"
                  />
                  <span>
                    <span className="block text-sm font-semibold">Group sequence</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                      Shared copy for everyone, with the existing A/B test option. Up to 50 Leads.
                    </span>
                  </span>
                </label>
                <label
                  className={`flex cursor-pointer gap-3 border p-3 transition ${mode === 'individual' ? 'border-primary bg-primary/[0.045]' : 'border-border hover:bg-secondary/40'}`}
                  data-testid="option-individual-sequence"
                >
                  <input
                    type="radio"
                    name="sequence-mode"
                    value="individual"
                    checked={mode === 'individual'}
                    onChange={() => changeMode('individual')}
                    data-testid="radio-sequence-individual"
                    className="mt-1 accent-primary"
                  />
                  <span>
                    <span className="block text-sm font-semibold">Individualized cohort</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                      One tailored CSV row per Lead. Drafts wait for reviewer approval. Up to 200 Leads.
                    </span>
                  </span>
                </label>
              </fieldset>
            </section>

            <section className="border border-border bg-card p-4 sm:p-5" data-testid="section-salesforce-access">
              <div className="flex items-start gap-3">
                <span className="flex size-8 items-center justify-center rounded-sm bg-accent text-accent-foreground">
                  <ShieldCheck className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">Salesforce access</h2>
                  {access.isPending ? (
                    <div className="mt-3 space-y-2" role="status" data-testid="skeleton-admin-access">
                      <div className="h-3 w-3/4 animate-pulse bg-secondary" />
                      <div className="h-3 w-1/2 animate-pulse bg-secondary" />
                      <span className="sr-only">Checking administrator access</span>
                    </div>
                  ) : access.isError ? (
                    <div className="mt-2 space-y-2" role="alert" data-testid="status-admin-access-error">
                      <p className="text-sm text-destructive">Could not confirm administrator access.</p>
                      <button
                        type="button"
                        onClick={() => void access.refetch()}
                        data-testid="button-retry-admin-access"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline underline-offset-4"
                      >
                        <RefreshCw className="size-3" /> Retry access check
                      </button>
                    </div>
                  ) : !admin ? (
                    <p className="mt-1 text-sm text-muted-foreground" role="status" data-testid="status-admin-required">
                      A Glyph administrator is required to use the shared Salesforce connection.
                    </p>
                  ) : (
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground" data-testid="status-admin-confirmed">
                      Administrator access confirmed. Only Leads without a disabled reason can be selected.
                    </p>
                  )}
                </div>
              </div>
            </section>
          </div>

          <section className="min-w-0 border border-border bg-card p-4 sm:p-5" data-testid="section-select-leads">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Audience</p>
                <h2 className="mt-1 font-display text-xl font-bold">Select Salesforce Leads</h2>
              </div>
              <div className="border border-border bg-background px-2.5 py-1 text-xs font-mono" data-testid="text-selection-count">
                {selectedIds.length}<span className="text-muted-foreground"> / {maxLeads}</span>
              </div>
            </div>
            <form onSubmit={searchLeads} className="flex gap-2">
              <label className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  aria-label="Search Salesforce Leads"
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                  maxLength={100}
                  disabled={busy || !admin}
                  placeholder="Name, email or company"
                  data-testid="input-salesforce-search"
                  className="h-10 w-full border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                />
              </label>
              <button
                type="submit"
                disabled={busy || !admin || leads.isFetching}
                data-testid="button-search-salesforce"
                className="inline-flex shrink-0 items-center gap-2 border border-border bg-secondary px-3 text-sm font-semibold text-secondary-foreground transition hover:bg-secondary/70 disabled:opacity-50"
              >
                <Search className="size-3.5" />
                <span className="hidden sm:inline">Search</span>
              </button>
            </form>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground" data-testid="text-search-selection-note">
              Searching again clears the current selection. Paging through the same search keeps selected Leads.
            </p>

            {!admin ? null : leads.isError ? (
              <div className="my-5 border border-destructive/30 bg-destructive/[0.04] p-4" role="alert" data-testid="status-leads-error">
                <p className="text-sm font-medium">Salesforce results could not be loaded.</p>
                <p className="mt-1 text-xs text-muted-foreground">{errorMessage(leads.error)}</p>
                <button
                  type="button"
                  onClick={() => void leads.refetch()}
                  data-testid="button-retry-salesforce-search"
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline underline-offset-4"
                >
                  <RefreshCw className="size-3" /> Retry search
                </button>
              </div>
            ) : queryPending ? (
              <div className="my-4 space-y-2" role="status" data-testid="skeleton-salesforce-leads">
                {[0, 1, 2].map((item) => (
                  <div key={item} className="flex items-center gap-3 border-b border-border py-3">
                    <div className="size-4 animate-pulse bg-secondary" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="h-3 w-2/5 animate-pulse bg-secondary" />
                      <div className="h-2.5 w-3/5 animate-pulse bg-secondary" />
                    </div>
                  </div>
                ))}
                <span className="sr-only">Loading Salesforce Leads</span>
              </div>
            ) : resultsReady ? (
              <>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-y border-border py-2 text-xs">
                  <p className="text-muted-foreground" role="status" data-testid="status-salesforce-result-count">
                    {leads.data.leads.length} Leads on this page
                    {leads.data.nextAfter ? ' · more available' : ''}
                  </p>
                  <button
                    type="button"
                    onClick={selectEligiblePage}
                    disabled={busy || selectedIds.length >= maxLeads || eligibleOnPage.every((lead) => selectedIds.includes(lead.id))}
                    data-testid="button-select-eligible-page"
                    className="font-semibold text-primary underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Select eligible on page
                  </button>
                </div>
                {leads.data.leads.length ? (
                  <ul className="max-h-[27rem] divide-y divide-border overflow-y-auto" data-testid="list-salesforce-leads">
                    {leads.data.leads.map((lead) => (
                      <LeadOption
                        key={lead.id}
                        lead={lead}
                        checked={selectedIds.includes(lead.id)}
                        disabled={
                          busy ||
                          !!lead.disabledReason ||
                          (!selectedIds.includes(lead.id) && selectedIds.length >= maxLeads)
                        }
                        onToggle={() => toggleLead(lead.id)}
                      />
                    ))}
                  </ul>
                ) : (
                  <div className="my-5 border border-dashed border-border bg-background px-4 py-7 text-center" data-testid="empty-salesforce-leads">
                    <p className="text-sm font-medium">No Salesforce Leads match this search.</p>
                    <p className="mt-1 text-xs text-muted-foreground">Try another name, email address or company.</p>
                  </div>
                )}
                <div className="mt-3 flex items-center justify-between gap-3">
                  <div className="flex gap-2">
                    {page.after && (
                      <button
                        type="button"
                        onClick={() => setPage({ search: page.search })}
                        disabled={busy || leads.isFetching}
                        data-testid="button-salesforce-first-page"
                        className="border border-border px-3 py-1.5 text-xs font-medium disabled:opacity-40"
                      >
                        First page
                      </button>
                    )}
                    {leads.data.nextAfter && (
                      <button
                        type="button"
                        onClick={() => setPage({ search: page.search, after: leads.data?.nextAfter ?? undefined })}
                        disabled={busy || leads.isFetching}
                        data-testid="button-salesforce-next-page"
                        className="inline-flex items-center gap-1.5 border border-border px-3 py-1.5 text-xs font-medium disabled:opacity-40"
                      >
                        Next page <ArrowRight className="size-3" />
                      </button>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground" data-testid="text-selected-across-pages">
                    {selectedIds.length} selected across pages
                  </span>
                </div>
              </>
            ) : (
              <div className="my-5 border border-dashed border-border bg-background p-5 text-center" data-testid="empty-salesforce-prompt">
                <p className="text-sm font-medium">Search all available Leads</p>
                <p className="mt-1 text-xs text-muted-foreground">Results appear 25 per page. Your page selection is retained when you continue browsing.</p>
              </div>
            )}

            {selectionMessage && (
              <p className="mt-3 text-xs text-muted-foreground" role="status" data-testid="status-selection-cleared">
                {selectionMessage}
              </p>
            )}
            <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted-foreground" data-testid="text-audience-limit">
                Select up to {maxLeads} eligible Leads for this {mode === 'group' ? 'shared sequence' : 'individual cohort'}.
              </p>
              <button
                type="button"
                onClick={continueToCopy}
                disabled={!sequenceName || !organizationId || !selectedIds.length || busy}
                data-testid="button-continue-to-copy"
                className="inline-flex items-center justify-center gap-2 rounded-sm bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Continue to copy <ArrowRight className="size-4" />
              </button>
            </div>
          </section>
        </div>
      ) : step === 2 ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-card px-4 py-3" data-testid="summary-audience">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Audience locked in</p>
              <p className="mt-1 truncate text-sm font-semibold">{sequenceName}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs" data-testid="text-selected-leads-summary">{selectedIds.length} Leads selected</span>
              <button
                type="button"
                onClick={backToSelection}
                disabled={busy}
                data-testid="button-edit-audience"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary underline underline-offset-4 disabled:opacity-40"
              >
                <ArrowLeft className="size-3" /> Edit audience
              </button>
            </div>
          </div>

          {mode === 'group' ? (
            <section className="border border-border bg-card p-4 sm:p-6" data-testid="section-group-copy">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">Shared sequence</p>
                  <h2 className="mt-1 font-display text-2xl font-bold">Write the steps</h2>
                  <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                    Each selected Lead receives this shared sequence. You can enable an A/B test for the complete sequence.
                  </p>
                </div>
                <span className="border border-border bg-background px-2.5 py-1 font-mono text-xs" data-testid="text-copy-step-count">
                  {steps.length} {steps.length === 1 ? 'step' : 'steps'}
                </span>
              </div>
              <SequenceStepsEditor steps={steps} onChange={setSteps} disabled={busy} />
              {parsedSteps.problem && (
                <p className="mt-4 border-l-2 border-primary bg-primary/[0.045] px-3 py-2 text-sm" role="status" data-testid="status-group-copy-validation">
                  {parsedSteps.problem}
                </p>
              )}
            </section>
          ) : (
            <section className="border border-border bg-card p-4 sm:p-6" data-testid="section-individual-copy">
              <div className="mb-5 border-b border-border pb-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">Individualized cohort</p>
                <h2 className="mt-1 font-display text-2xl font-bold">Upload tailored drafts</h2>
                <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
                  Choose the CSV for this exact Lead selection. It is parsed in your browser and only validated structured draft data is submitted; the raw file is never sent.
                </p>
              </div>
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,0.75fr)]">
                <div>
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(event) => void loadCsv(event.target.files?.[0])}
                    disabled={busy}
                    data-testid="input-individual-drafts-csv"
                    className="sr-only"
                    aria-label="Choose individualized draft CSV"
                  />
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    disabled={busy}
                    data-testid="button-choose-individual-csv"
                    className="flex min-h-36 w-full flex-col items-center justify-center border border-dashed border-input bg-background px-5 py-6 text-center transition hover:border-primary hover:bg-primary/[0.025] disabled:opacity-50"
                  >
                    <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
                      <FileUp className="size-5" />
                    </span>
                    <span className="text-sm font-semibold">{csvName || 'Choose a CSV file'}</span>
                    <span className="mt-1 text-xs text-muted-foreground">
                      {parsingCsv ? 'Reading and validating locally…' : 'CSV only · maximum 200 Leads'}
                    </span>
                  </button>
                  {csvError && (
                    <p className="mt-3 text-sm text-destructive" role="alert" data-testid="status-individual-csv-error">
                      {csvError}
                    </p>
                  )}
                  {csvMatch && (
                    <div
                      className={`mt-3 border p-3 text-sm ${csvMatch.exact ? 'border-accent-border bg-accent/35' : 'border-primary/35 bg-primary/[0.035]'}`}
                      role={csvMatch.exact ? 'status' : 'alert'}
                      data-testid="status-csv-lead-match"
                    >
                      <p className="font-semibold">
                        {csvMatch.exact
                          ? `${csvMatch.count} CSV rows match the selected Leads`
                          : 'CSV rows must match the selection exactly'}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        IDs are compared using their first 15 characters. No rows may be missing, extra or duplicated.
                      </p>
                      {!csvMatch.exact && (
                        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                          {!!csvMatch.missing.length && <li>{csvMatch.missing.length} selected Lead{csvMatch.missing.length === 1 ? '' : 's'} missing from the CSV.</li>}
                          {!!csvMatch.extra.length && <li>{csvMatch.extra.length} CSV row{csvMatch.extra.length === 1 ? '' : 's'} are not selected.</li>}
                          {!!csvMatch.duplicateCount && <li>{csvMatch.duplicateCount} duplicate normalized ID{csvMatch.duplicateCount === 1 ? '' : 's'}.</li>}
                          {!csvMatch.missing.length && !csvMatch.extra.length && !csvMatch.duplicateCount && <li>The CSV row count differs from the selected Lead count.</li>}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
                <aside className="border border-border bg-secondary/35 p-4" data-testid="notice-individual-review">
                  <p className="text-sm font-semibold">Review comes before enrollment</p>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    This step stages pending individual drafts only. A reviewer must approve them before any individual enrollment or sending can begin.
                  </p>
                  <p className="mt-3 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
                    Include the required Salesforce Lead ID and all three email subject/body pairs in the CSV. The parser validates copy, flagged rows, organization and duplicate IDs locally.
                  </p>
                </aside>
              </div>
            </section>
          )}

          {submitError && (
            <div
              className="flex flex-col gap-2 border border-destructive/30 bg-destructive/[0.04] p-4"
              role="alert"
              data-testid="status-sequence-submit-error"
            >
              <p className="text-sm font-semibold">Submission did not complete</p>
              <p className="text-sm text-muted-foreground">{submitError}</p>
              <p className="text-xs text-muted-foreground">
                Nothing retries automatically. Review the status, then retry only when ready.
              </p>
            </div>
          )}

          <footer className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={backToSelection}
              disabled={busy}
              data-testid="button-back-to-audience"
              className="inline-flex items-center justify-center gap-2 border border-border px-4 py-2.5 text-sm font-semibold transition hover:bg-secondary disabled:opacity-45"
            >
              <ArrowLeft className="size-4" /> Back to audience
            </button>
            <div className="flex flex-col items-stretch gap-2 sm:items-end">
              {mode === 'individual' && csvFile && !csvMatch?.exact && (
                <p className="text-xs text-muted-foreground" data-testid="hint-csv-match-required">
                  Resolve the CSV and selection mismatch to continue.
                </p>
              )}
              <button
                type="button"
                onClick={() =>
                  mode === 'group'
                    ? void prepareGroup()
                    : void stageIndividual()
                }
                disabled={mode === 'group' ? !canPrepareGroup : !canSubmit}
                data-testid="button-submit-sequence-creation"
                className="inline-flex items-center justify-center gap-2 rounded-sm bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {busy ? (
                  <>
                    <span className="size-3.5 animate-pulse rounded-full bg-primary-foreground/70" />
                    {parsingCsv
                      ? 'Validating CSV…'
                      : mode === 'group'
                        ? 'Saving paused sequence…'
                        : 'Staging drafts…'}
                  </>
                ) : mode === 'group' ? (
                  <>Save paused and review copy <ArrowRight className="size-4" /></>
                ) : (
                  <>Stage drafts for review <ArrowRight className="size-4" /></>
                )}
              </button>
            </div>
          </footer>
        </div>
      ) : (
        <div className="space-y-5" data-testid="section-group-review">
          <section className="border border-border bg-card p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
                  Saved paused · no emails scheduled
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold">
                  Review personalized copy
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Preview the saved copy for at least one selected Lead before activation and enrollment.
                </p>
              </div>
              {preparedSequenceId && (
                <Link
                  href={`/sequences/${preparedSequenceId}`}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-primary underline underline-offset-4"
                >
                  Edit saved sequence <LinkIcon className="size-3.5" />
                </Link>
              )}
            </div>
            <SalesforceCopyPreview
              sequenceId={preparedSequenceId}
              organizationId={organizationId}
              leads={selectedLeads}
              disabled={busy}
              onPreviewChange={setPreviewReady}
            />
          </section>

          <section className="border border-border bg-secondary/35 p-4">
            <label
              className="flex cursor-pointer items-start gap-3 text-sm"
              data-testid="label-permission-confirmation"
            >
              <input
                type="checkbox"
                checked={permissionConfirmed}
                onChange={(event) => setPermissionConfirmed(event.target.checked)}
                disabled={busy}
                data-testid="checkbox-group-permission"
                className="mt-0.5 accent-primary"
              />
              <span>
                <span className="block font-semibold">
                  Confirm permission for automatic email
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                  I have permission to email these Leads automatically and share their imported contact details in Glyph. This confirmation activates the sequence and submits the selected Leads for enrollment.
                </span>
              </span>
            </label>
            {!previewReady && (
              <p className="mt-3 text-xs text-muted-foreground" data-testid="hint-group-preview-required">
                Preview personalized copy for a selected Lead before continuing.
              </p>
            )}
          </section>

          {submitError && (
            <div
              className="border border-destructive/30 bg-destructive/[0.04] p-4"
              role="alert"
              data-testid="status-sequence-submit-error"
            >
              <p className="text-sm font-semibold">Enrollment did not complete</p>
              <p className="mt-1 text-sm text-muted-foreground">{submitError}</p>
            </div>
          )}

          <footer className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              {previewReady
                ? 'Preview checked. Activation and enrollment require your final confirmation.'
                : 'The sequence remains paused until copy is previewed and you confirm enrollment.'}
            </p>
            <button
              type="button"
              onClick={() => void enrollGroup()}
              disabled={!canEnrollGroup}
              data-testid="button-activate-and-enroll"
              className="inline-flex items-center justify-center gap-2 rounded-sm bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? 'Activating and enrolling…' : 'Activate and enroll selected Leads'}
              <ArrowRight className="size-4" />
            </button>
          </footer>
        </div>
      )}

      <footer className="flex justify-end border-t border-border pt-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          data-testid="button-cancel-sequence-creation"
          className="px-3 py-2 text-sm font-medium text-muted-foreground transition hover:text-foreground disabled:opacity-40"
        >
          {complete ? 'Close' : 'Cancel'}
        </button>
      </footer>
    </section>
  );
}

function LeadOption({
  lead,
  checked,
  disabled,
  onToggle,
}: {
  lead: SalesforceLead;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const displayName = [lead.firstName, lead.lastName].filter(Boolean).join(' ') || 'Unnamed Lead';
  return (
    <li className={`flex items-start gap-3 px-2 py-3 ${lead.disabledReason ? 'opacity-60' : ''}`} data-testid={`row-salesforce-lead-${lead.id}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onToggle}
        aria-label={`Select ${lead.email || displayName}`}
        data-testid={`checkbox-salesforce-lead-${lead.id}`}
        className="mt-1 size-4 shrink-0 accent-primary disabled:cursor-not-allowed"
      />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span className="truncate text-sm font-semibold" data-testid={`text-salesforce-lead-name-${lead.id}`}>{displayName}</span>
          <span className="break-all text-xs text-muted-foreground">{lead.email || 'No email'}</span>
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{lead.company || 'No company listed'}</span>
        {lead.disabledReason && (
          <span className="mt-1 block text-xs text-destructive" data-testid={`status-salesforce-lead-disabled-${lead.id}`}>
            {lead.disabledReason}
          </span>
        )}
      </span>
    </li>
  );
}

export default SequenceCreationWizard;
