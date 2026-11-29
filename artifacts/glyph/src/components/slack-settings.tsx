import { useEffect } from 'react';
import { IntegrationAccessNotice } from './integration-access-notice';
import { useUser } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import {
  type SlackSettingsState,
  useGetSystemAccess,
  useGetSlackSettings,
  useUpdateSlackSettings,
  useTestSlackConnection,
  getGetSlackSettingsQueryKey,
  getGetSystemAccessQueryKey,
} from '@workspace/api-client-react';
import { useSession, errorText } from '@/lib/glyph';

function slackEditorAccess(
  isSignedIn: boolean | undefined,
  access: {
    data?: { isSystemAdmin: boolean };
    isPending: boolean;
    isError: boolean;
  },
  state: { data?: SlackSettingsState },
) {
  return {
    visible:
      isSignedIn &&
      (!!access.data?.isSystemAdmin ||
        !!state.data?.configured ||
        access.isPending ||
        access.isError),
    admin: !access.isPending && !access.isError && !!access.data?.isSystemAdmin,
  };
}

function useSlackEditor() {
  const { isSignedIn } = useSession();
  const { user } = useUser();
  const cache = useQueryClient();
  const access = useGetSystemAccess({
    query: {
      enabled: isSignedIn,
      retry: false,
      staleTime: 60_000,
      queryKey: [...getGetSystemAccessQueryKey(), user?.id ?? 'signed-out'],
    },
  });
  const key = [...getGetSlackSettingsQueryKey(), user?.id ?? 'signed-out'];
  const state = useGetSlackSettings({
    query: {
      enabled: isSignedIn,
      queryKey: key,
      retry: false,
      staleTime: 5000,
      refetchInterval: 30_000,
    },
  });
  const update = useUpdateSlackSettings({
    mutation: {
      onSettled: async () => {
        await cache.invalidateQueries({ queryKey: key });
      },
    },
  });
  const connection = useTestSlackConnection();
  const resetUpdate = update.reset;
  const resetConnection = connection.reset;
  useEffect(() => {
    resetUpdate();
    resetConnection();
  }, [user?.id, resetUpdate, resetConnection]);
  return {
    ...slackEditorAccess(isSignedIn, access, state),
    access,
    state,
    update,
    connection,
  };
}
export function SlackSettings() {
  const { visible, admin, access, state, update, connection } =
    useSlackEditor();
  if (!visible) return null;
  const data = state.data;
  const busy = update.isPending || connection.isPending;
  const error = state.error ?? update.error ?? connection.error;
  return (
    <section
      className="space-y-3 border border-border bg-card p-5"
      data-testid="settings-slack"
    >
      <h2 className="font-display text-lg font-bold">
        Slack activity · #ops-sales
      </h2>
      <p className="text-sm text-muted-foreground">
        Share only your account’s new confirmed sends, pixel-load signals,
        tracked-link requests and detected replies. Everyone in the connected
        channel can see message subjects and recipient addresses. Email bodies,
        attachments and tracked URLs are not sent. No historical backfill.
      </p>
      <p className="text-xs text-muted-foreground">
        Opens and clicks are approximate signals, not verified human reads or
        recipient identity. An alert already being submitted may finish after
        disabling. Uncertain posts are held and never automatically resent.
      </p>
      <IntegrationAccessNotice
        id="slack-access-notice"
        loading={access.isPending}
        error={access.isError}
        admin={admin}
        preview={data?.workerEnabled === false}
        retry={() => {
          void access.refetch();
        }}
      />
      {data && <SlackDeliveryStatus data={data} />}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {errorText(error)}
        </p>
      )}
      {connection.isSuccess && (
        <p role="status" className="text-sm">
          Connection test posted to #ops-sales. This does not enable activity
          forwarding.
        </p>
      )}
      <SlackControls
        editor={{ state, update, connection }}
        data={data}
        busy={busy}
        admin={admin}
      />
    </section>
  );
}

function SlackControls({
  editor: { state, update, connection },
  data,
  busy,
  admin,
}: {
  editor: Pick<
    ReturnType<typeof useSlackEditor>,
    'state' | 'update' | 'connection'
  >;
  data: SlackSettingsState | undefined;
  busy: boolean;
  admin: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        disabled={slackToggleDisabled(data, busy, admin)}
        onClick={() => update.mutate({ data: { enabled: !data?.enabled } })}
        className="rounded-sm border border-border px-3 py-2 text-sm disabled:opacity-40"
        data-testid="button-slack-enable"
        aria-describedby="slack-access-notice"
      >
        {update.isPending
          ? 'Saving…'
          : data?.enabled
            ? 'Disable my Slack alerts'
            : 'Enable for my activity'}
      </button>
      <button
        type="button"
        disabled={busy || !data || !admin}
        onClick={() => connection.mutate()}
        className="rounded-sm border border-border px-3 py-2 text-sm disabled:opacity-40"
        data-testid="button-slack-test"
        aria-describedby="slack-access-notice"
      >
        {connection.isPending ? 'Sending test…' : 'Send connection test'}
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
function SlackDeliveryStatus({ data }: { data: SlackSettingsState }) {
  return (
    <p className="font-mono text-xs" data-testid="slack-delivery-status">
      {data.enabled ? 'Enabled' : 'Disabled'} · {data.counts.pending ?? 0}{' '}
      queued · {data.counts.sending ?? 0} submitting · {data.counts.sent ?? 0}{' '}
      confirmed · {(data.counts.uncertain ?? 0) + (data.counts.blocked ?? 0)}{' '}
      held for review
    </p>
  );
}
function slackToggleDisabled(
  data: SlackSettingsState | undefined,
  busy: boolean,
  admin: boolean,
) {
  if (busy || !data) return true;
  return !data.enabled && (!data.workerEnabled || !admin);
}
