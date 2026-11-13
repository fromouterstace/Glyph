import { QueryCache, QueryClient, MutationCache } from '@tanstack/react-query';
import { retryRead, sessionHealth } from './session-health';

export function createAppQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({ onError: sessionHealth.reject }),
    mutationCache: new MutationCache({ onError: sessionHealth.reject }),
    defaultOptions: {
      queries: {
        retry: retryRead,
        enabled: () => !sessionHealth.getSnapshot(),
        refetchOnWindowFocus: false,
      },
    },
  });
}
