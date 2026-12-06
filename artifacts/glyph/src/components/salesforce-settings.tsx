import { useEffect, useState } from 'react';
import { IntegrationAccessNotice } from './integration-access-notice';
import { useUser } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetSalesforceSettings,
  useUpdateSalesforceSettings,
  useVerifySalesforceConnection,
  getGetSalesforceSettingsQueryKey,
  useGetSystemAccess,
  getGetSystemAccessQueryKey,
  type SalesforceSettingsState,
  type SalesforceDeliveryResult,
} from '@workspace/api-client-react';
import { useSession, errorText } from '@/lib/glyph';

function useSalesforceEditor() {
  const { isSignedIn } = useSession();
  const { user } = useUser();
  const cache = useQueryClient();
  const key = [...getGetSalesforceSettingsQueryKey(), user?.id ?? 'signed-out'];
  const state = useGetSalesforceSettings({
    query: {
      enabled: isSignedIn,
      queryKey: key,
      retry: false,
      refetchInterval: 30_000,
    },
  });
  const access = useGetSystemAccess({
    query: {
      enabled: isSignedIn,
      retry: false,
      staleTime: 60_000,
      queryKey: [...getGetSystemAccessQueryKey(), user?.id ?? 'signed-out'],
    },
  });
  const update = useUpdateSalesforceSettings({
    mutation: {
      onSettled: async () => {
        await cache.invalidateQueries({ queryKey: key });
      },
    },
  });
  const verify = useVerifySalesforceConnection();
  const resetUpdate = update.reset;
  const resetVerify = verify.reset;
  useEffect(() => {
    resetUpdate();
    resetVerify();
  }, [user?.id, resetUpdate, resetVerify]);
  const admin =
    !access.isPending && !access.isError && !!access.data?.isSystemAdmin;
  return { isSignedIn, state, access, update, verify, admin };
}
export function SalesforceSettings() {
  const { isSignedIn, state, access, update, verify, admin } =
    useSalesforceEditor();
  if (!isSignedIn) return null;
  const data = state.data;
  const error = state.error ?? update.error ?? verify.error;
  const busy = update.isPending || verify.isPending;
  return (
    <section
      className="space-y-3 border border-border bg-card p-5"
      data-testid="settings-salesforce"
    >
      <h2 className="font-display text-lg font-bold">Salesforce activity</h2>
      <p className="text-sm text-muted-foreground">
        Log your new confirmed sends, pixel-load signals, tracked-link requests
        and detected replies as completed Salesforce activities. Match by
        recipient email to an existing Lead or Contact. Contact activity is
        logged to every linked Opportunity, including closed opportunities;
        without one it stays on the Contact.
      </p>
      <p className="text-sm text-muted-foreground">
        Salesforce users with access to those records can see email subjects,
        recipient addresses and event times. Email bodies, attachments and
        tracked URLs are not exported. No historical backfill or automatic lead
        creation. Duplicate email matches are held instead of guessed.
      </p>
      <p className="text-xs text-muted-foreground">
        Opens and clicks are approximate signals, not verified human engagement.
        Uncertain writes are held, not automatically repeated. A write already
        submitted may finish after disabling.
      </p>
      <IntegrationAccessNotice
        id="salesforce-access-notice"
        loading={access.isPending}
        error={access.isError}
        admin={admin}
        preview={data?.workerEnabled === false}
        retry={() => {
          void access.refetch();
        }}
      />
      {data && <SalesforceStatus data={data} />}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {errorText(error)}
        </p>
      )}
      {verify.isSuccess && (
        <p role="status" className="text-sm">
          Salesforce identity and activity-creation permission verified. No
          records were created. Automatic logging is unchanged.
        </p>
      )}
      <SalesforceControls
        editor={{ state, update, verify }}
        data={data}
        busy={busy}
        admin={admin}
      />
      {data && (
        <SalesforceCalendarClickControls
          data={data}
          update={update}
          busy={busy}
          admin={admin}
        />
      )}
      {data && <SalesforceRecent rows={data.recent} />}
    </section>
  );
}

function SalesforceControls({
  editor: { state, update, verify },
  data,
  busy,
  admin,
}: {
  editor: Pick<
    ReturnType<typeof useSalesforceEditor>,
    'state' | 'update' | 'verify'
  >;
  data: SalesforceSettingsState | undefined;
  busy: boolean;
  admin: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        className="rounded-sm border border-border px-3 py-2 text-sm disabled:opacity-40"
        data-testid="button-salesforce-enable"
        aria-describedby="salesforce-access-notice"
        disabled={toggleDisabled(data, busy, admin)}
        onClick={() => update.mutate({ data: { enabled: !data?.enabled } })}
      >
        {update.isPending
          ? 'Saving…'
          : data?.enabled
            ? 'Disable my Salesforce logging'
            : 'Enable for my activity'}
      </button>
      <button
        type="button"
        className="rounded-sm border border-border px-3 py-2 text-sm disabled:opacity-40"
        data-testid="button-salesforce-verify"
        aria-describedby="salesforce-access-notice"
        disabled={busy || !admin}
        onClick={() => verify.mutate()}
      >
        {verify.isPending ? 'Checking…' : 'Verify connection'}
      </button>
      {state.isError && (
        <button
          type="button"
          onClick={() => {
            void state.refetch();
          }}
        >
          Retry loading
        </button>
      )}
    </div>
  );
}
function toggleDisabled(
  data: SalesforceSettingsState | undefined,
  busy: boolean,
  admin: boolean,
) {
  if (busy || !data) return true;
  return !data.enabled && (!admin || !data.workerEnabled);
}

function SalesforceCalendarClickControls({
  data,
  update,
  busy,
  admin,
}: {
  data: SalesforceSettingsState;
  update: ReturnType<typeof useSalesforceEditor>['update'];
  busy: boolean;
  admin: boolean;
}) {
  const [url, setUrl] = useState(data.calendarClickUrl);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setUrl(data.calendarClickUrl);
  }, [data.calendarClickUrl, dirty]);
  useEffect(() => {
    if (update.isSuccess) setDirty(false);
  }, [update.isSuccess]);
  const workflowBusy = busy || update.isPending;
  const counts = data.calendarClickCounts;
  return (
    <div className="space-y-3 border-t border-border pt-4">
      <h3 className="font-display font-bold">Calendar-link Salesforce workflow</h3>
      <p className="text-sm text-muted-foreground">
        When Glyph records a click on this HTTPS link in a tracked, confirmed
        email, it checks <code>Calendar_to_LinkedIn_Task</code> on a Salesforce
        Lead only when the message has exactly one recipient and exactly one
        matching Lead. Ambiguous recipients or duplicate Leads are not updated.
      </p>
      <p className="text-xs text-muted-foreground">
        Click tracking is approximate: scanners, forwarding, or privacy tools
        may generate signals. Email alerts use your existing Glyph email-alert
        consent and verified mailbox, with at most one click alert per tracked
        email. This only applies to future tracked clicks.
      </p>
      <p
        className="font-mono text-xs"
        data-testid="salesforce-calendar-click-status"
      >
        {data.calendarClickEnabled ? 'Enabled' : 'Disabled'} ·{' '}
        {counts.pending ?? 0} queued · {counts.sent ?? 0} leads updated/already
        checked · {counts.uncertain ?? 0} uncertain ·{' '}
        {counts.blocked ?? 0} held · {counts.unmatched ?? 0} unmatched
      </p>
      <label className="block space-y-1 text-sm">
        <span>Calendar link to monitor</span>
        <input
          type="url"
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            setDirty(true);
          }}
          maxLength={2048}
          placeholder="https://calendar.notion.so/meet/..."
          className="w-full rounded-sm border border-border bg-background px-3 py-2"
          disabled={workflowBusy}
          data-testid="salesforce-calendar-click-url"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-sm border border-border px-3 py-2 text-sm disabled:opacity-40"
          disabled={
            workflowBusy ||
            !data.workerEnabled ||
            !admin ||
            !url.trim() ||
            (data.calendarClickEnabled &&
              !dirty &&
              url.trim() === data.calendarClickUrl)
          }
          onClick={() =>
            update.mutate({
              data: {
                calendarClickEnabled: true,
                calendarClickUrl: url.trim(),
              },
            })
          }
        >
          {update.isPending
            ? 'Checking and saving…'
            : data.calendarClickEnabled
              ? 'Update monitored link'
              : 'Enable workflow'}
        </button>
        {data.calendarClickEnabled && (
          <button
            type="button"
            className="rounded-sm border border-border px-3 py-2 text-sm disabled:opacity-40"
            disabled={workflowBusy}
            onClick={() =>
              update.mutate({ data: { calendarClickEnabled: false } })
            }
          >
            Disable workflow
          </button>
        )}
      </div>
    </div>
  );
}

function SalesforceRecent({ rows }: { rows: SalesforceDeliveryResult[] }) {
  return rows.length > 0 ? (
    <div className="space-y-1 text-xs" data-testid="salesforce-recent">
      <h3 className="font-medium">Recent sync results</h3>
      {rows.map((row) => (
        <p key={row.eventId} className="break-words">
          {row.status} · {row.confirmedTasks} confirmed activities
          {row.errorCode ? ` · ${row.errorCode.replaceAll('_', ' ')}` : ''}
          {' · '}
          {new Date(row.updatedAt).toLocaleString()}
        </p>
      ))}
    </div>
  ) : null;
}
function SalesforceStatus({ data }: { data: SalesforceSettingsState }) {
  return (
    <p className="font-mono text-xs" data-testid="salesforce-delivery-status">
      {data.enabled ? 'Enabled' : 'Disabled'} · {data.counts.pending ?? 0}{' '}
      queued · {data.counts.sending ?? 0} submitting · {data.counts.sent ?? 0}{' '}
      events logged ·{' '}
      {(data.counts.uncertain ?? 0) + (data.counts.blocked ?? 0)} held ·{' '}
      {data.counts.unmatched ?? 0} unmatched
    </p>
  );
}
