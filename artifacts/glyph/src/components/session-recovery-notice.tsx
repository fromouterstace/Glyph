import { useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { sessionHealth } from '@/lib/session-health';

function RetryConnection() {
  const client = useQueryClient();
  return (
    <button
      type="button"
      className="mt-2 rounded-sm border px-3 py-1.5 font-medium"
      onClick={() => {
        sessionHealth.reset();
        void client.invalidateQueries();
      }}
    >
      Retry connection
    </button>
  );
}

export function SessionRecoveryNotice() {
  const rejected = useSyncExternalStore(
    sessionHealth.subscribe,
    sessionHealth.getSnapshot,
    sessionHealth.getSnapshot,
  );
  if (!rejected) return null;
  return (
    <div
      role="alert"
      className="border-b border-primary/40 bg-primary/5 p-4 text-sm"
    >
      <p>
        Your session could not be verified. Background polling is paused. Keep
        this tab open to preserve unsaved edits. Sign in again in another tab if
        needed, then retry the connection here.
      </p>
      <RetryConnection />
    </div>
  );
}
