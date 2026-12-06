import { useUser } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetCompanyResearchQueryKey,
  getGetCompanyResearchSettingsQueryKey,
  getGetSettingsQueryKey,
  useGetSettings,
  useGetCompanyResearch,
  useGetCompanyResearchSettings,
  useRequestCompanyResearch,
  useUpdateCompanyResearchSettings,
} from '@workspace/api-client-react';
import { useToast } from '@/hooks/use-toast';
import { errorText, usePoll, useSession } from '@/lib/glyph';

export function useCompanyResearch(companyId: string) {
  const { canRequest } = useSession();
  const { user } = useUser();
  const owner = user?.id ?? 'signed-out';
  const poll = usePoll();
  const qc = useQueryClient();
  const { toast } = useToast();
  const settingsKey = [...getGetCompanyResearchSettingsQueryKey(), owner];
  const researchKey = [...getGetCompanyResearchQueryKey(companyId), owner];

  const account = useGetSettings({
    query: { enabled: canRequest, queryKey: getGetSettingsQueryKey() },
  });
  // Mirrors the API guard: read-only accounts cannot toggle or queue.
  const readOnly = !canRequest || (account.data?.readOnly ?? true);
  const settings = useGetCompanyResearchSettings({
    query: {
      enabled: canRequest,
      queryKey: settingsKey,
      retry: false,
      refetchInterval: poll,
    },
  });
  const research = useGetCompanyResearch(companyId, {
    query: {
      enabled: canRequest && !!companyId,
      queryKey: researchKey,
      refetchInterval: poll,
    },
  });

  const toggle = useUpdateCompanyResearchSettings({
    mutation: {
      onSuccess: (data) => {
        qc.setQueryData(settingsKey, data);
        void qc.invalidateQueries({
          queryKey: getGetCompanyResearchSettingsQueryKey(),
        });
        toast({
          title: data.enabled
            ? 'Research discovery enabled'
            : 'Research discovery disabled',
        });
      },
      onError: (e) =>
        toast({
          title: 'Could not update research',
          description: errorText(e),
          variant: 'destructive',
        }),
    },
  });
  const request = useRequestCompanyResearch({
    mutation: {
      onSuccess: () => {
        toast({ title: 'Research queued' });
        void qc.invalidateQueries({
          queryKey: getGetCompanyResearchQueryKey(companyId),
        });
      },
      onError: (e) =>
        toast({
          title: 'Could not queue research',
          description: errorText(e),
          variant: 'destructive',
        }),
    },
  });
  return {
    companyId,
    canRequest,
    readOnly,
    settings,
    research,
    toggle,
    request,
  };
}
