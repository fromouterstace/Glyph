import { useQueryClient } from '@tanstack/react-query';
import { RotateCw } from 'lucide-react';
import {
  getGetSystemAccessQueryKey,
  getListSalesforceCrmRecordsQueryKey,
  useGetSystemAccess,
  useRequestSalesforceCrmSync,
  type SalesforceCrmSyncStatus,
} from '@workspace/api-client-react';
import { errorText } from '@/lib/glyph';
import { ago } from '@/lib/salesforce-crm';

const PHASE: Record<SalesforceCrmSyncStatus['phase'], string> = {
  queued: 'Sync queued',
  syncing: 'Syncing',
  ready: 'Synced',
  error: 'Sync failed',
  paused: 'Sync paused',
};

const TONE: Record<SalesforceCrmSyncStatus['phase'], string> = {
  queued: 'bg-chart-4',
  syncing: 'bg-chart-2',
  ready: 'bg-chart-2',
  error: 'bg-destructive',
  paused: 'bg-chart-4',
};

function useSalesforceSyncStatus(sync: SalesforceCrmSyncStatus) {
  const qc = useQueryClient();
  const access = useGetSystemAccess({
    query: {
      retry: false,
      staleTime: 60_000,
      queryKey: getGetSystemAccessQueryKey(),
    },
  });
  const isAdmin = !!access.data?.isSystemAdmin;
  const request = useRequestSalesforceCrmSync({
    mutation: {
      onSuccess: () => {
        void qc.invalidateQueries({
          queryKey: getListSalesforceCrmRecordsQueryKey(),
        });
      },
    },
  });
  const busy =
    !import.meta.env.DEV &&
    (sync.phase === 'queued' || sync.phase === 'syncing');
  const pct =
    sync.expected && sync.expected > 0
      ? Math.min(100, (sync.processed / sync.expected) * 100)
      : null;
  const last = ago(sync.lastSuccessAt);
  const next = ago(sync.nextSyncAt);
  const phaseLabel = import.meta.env.DEV
    ? 'Preview: automatic sync paused'
    : PHASE[sync.phase];
  const refreshDisabled =
    request.isPending || import.meta.env.DEV || sync.phase === 'paused';
  return {
    access,
    isAdmin,
    request,
    busy,
    pct,
    last,
    next,
    phaseLabel,
    refreshDisabled,
  };
}

export function SalesforceSyncStatus({
  sync,
}: {
  sync: SalesforceCrmSyncStatus;
}) {
  const {
    isAdmin,
    request,
    busy,
    pct,
    last,
    next,
    phaseLabel,
    refreshDisabled,
  } = useSalesforceSyncStatus(sync);
  return (
    <div
      className="space-y-2 border-b border-border bg-secondary/40 px-4 py-3"
      data-testid="panel-sf-sync"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px]">
        <span className="flex items-center gap-2 font-medium uppercase tracking-wider">
          <span className="relative flex size-2">
            {busy && (
              <span
                className={`pulse-ring absolute inset-0 rounded-full ${TONE[sync.phase]}`}
              />
            )}
            <span
              className={`relative size-2 rounded-full ${TONE[sync.phase]}`}
            />
          </span>
          <span data-testid="text-sf-sync-phase">{phaseLabel}</span>
        </span>
        <span
          className="text-muted-foreground"
          data-testid="text-sf-sync-progress"
        >
          {sync.processed.toLocaleString('en-US')}
          {sync.expected !== null
            ? ` of ${sync.expected.toLocaleString('en-US')}`
            : ''}{' '}
          records mirrored{busy ? ' so far' : ''}
        </span>
        <span className="text-muted-foreground" data-testid="text-sf-sync-last">
          {last ? `Last complete sync ${last}` : 'No complete sync yet'}
        </span>
        {next && !busy && (
          <span className="text-muted-foreground">Next check {next}</span>
        )}
        {isAdmin && (
          <button
            type="button"
            data-testid="button-sf-sync"
            disabled={refreshDisabled}
            onClick={() => request.mutate()}
            className="ml-auto inline-flex items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:border-foreground/40 disabled:opacity-50"
          >
            <RotateCw className="size-3" />
            {request.isPending ? 'Requesting…' : 'Sync now'}
          </button>
        )}
      </div>
      <PreviewSyncNotice />
      {busy && (
        <div className="h-1 overflow-hidden bg-muted" aria-hidden>
          <div
            className={`h-full origin-left bg-chart-2 transition-transform duration-700 ${pct === null ? 'animate-pulse' : ''}`}
            style={{ transform: `scaleX(${(pct ?? 35) / 100})` }}
          />
        </div>
      )}
      <SyncNotes sync={sync} hadSuccess={!!last} request={request} />
    </div>
  );
}
function PreviewSyncNotice() {
  if (!import.meta.env.DEV) return null;
  return (
    <p className="text-xs text-muted-foreground">
      Salesforce syncing and refresh run only in published Glyph. Preview shows
      cached records.
    </p>
  );
}

function SyncNotes({
  sync,
  hadSuccess,
  request,
}: {
  sync: SalesforceCrmSyncStatus;
  hadSuccess: boolean;
  request: ReturnType<typeof useRequestSalesforceCrmSync>;
}) {
  const last = hadSuccess;
  return (
    <>
      {sync.phase === 'error' && (
        <p
          role="alert"
          className="text-xs text-destructive"
          data-testid="text-sf-sync-error"
        >
          {sync.error ?? 'The last Salesforce sync did not finish.'}{' '}
          {sync.processed > 0 || last
            ? 'Records already mirrored are still shown below.'
            : ''}
        </p>
      )}
      {request.isSuccess && (
        <p
          className="text-xs text-muted-foreground"
          data-testid="text-sf-sync-requested"
        >
          {request.data.requested
            ? 'Sync requested. Progress updates here automatically.'
            : 'Sync is already running or waiting for Salesforce’s cooldown.'}
        </p>
      )}
      {request.isError && (
        <p role="alert" className="text-xs text-destructive">
          Sync not requested: {errorText(request.error)}
        </p>
      )}
      {sync.omittedFields.length > 0 && (
        <p
          className="text-xs text-muted-foreground"
          data-testid="text-sf-omitted"
        >
          Not readable with the connected Salesforce access, so left blank:{' '}
          <span className="font-mono">{sync.omittedFields.join(', ')}</span>
        </p>
      )}
    </>
  );
}
