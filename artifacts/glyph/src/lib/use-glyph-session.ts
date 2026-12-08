import { useAuth } from '@clerk/react';
import { useSyncExternalStore } from 'react';
import { sessionHealth } from './session-health';

export function useSession() {
  const { isLoaded, isSignedIn } = useAuth();
  const rejected = useSyncExternalStore(
    sessionHealth.subscribe,
    sessionHealth.getSnapshot,
    sessionHealth.getSnapshot,
  );
  return {
    isLoaded,
    isSignedIn: !!isSignedIn,
    canRequest: !!isSignedIn && !rejected,
  };
}

/** Poll every 10s only when an authenticated session exists. */
export function usePoll() {
  const { canRequest } = useSession();
  return canRequest ? 10_000 : (false as const);
}
