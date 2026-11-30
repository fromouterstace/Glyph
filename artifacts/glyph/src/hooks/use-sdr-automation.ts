import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetSdrAutomationQueryKey,
  useGetSdrAutomation,
  useUpdateSdrAutomation,
  type SdrAutomation,
} from '@workspace/api-client-react';
import { errorText, useSession } from '@/lib/glyph';
import { offeringError } from '@/lib/sdr-outreach';
import { SDR_POLL_MS } from '@/lib/sdr';

export interface AutomationForm {
  enabled: boolean;
  offering: string;
  confirmed: boolean;
}

function formFrom(a: SdrAutomation): AutomationForm {
  return { enabled: a.enabled, offering: a.offering, confirmed: false };
}

/** The form is local and independent of the polled settings query. */
export function useSdrAutomation() {
  const { canRequest } = useSession();
  const qc = useQueryClient();
  const key = getGetSdrAutomationQueryKey();
  const q = useGetSdrAutomation({
    query: { enabled: canRequest, queryKey: key, refetchInterval: SDR_POLL_MS },
  });
  const [form, setForm] = useState<AutomationForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const upd = useUpdateSdrAutomation({
    mutation: {
      onSuccess: (a) => {
        qc.setQueryData(key, a);
        setForm(null);
        setError(null);
      },
      onError: (e) => setError(errorText(e)),
    },
  });
  const validation = form ? offeringError(form.enabled, form.offering) : null;
  const needsConfirm = !!form?.enabled;
  const canSave =
    !!form &&
    !validation &&
    (!needsConfirm || form.confirmed) &&
    !upd.isPending;
  return {
    q,
    form,
    setForm,
    error,
    validation,
    needsConfirm,
    canSave,
    saving: upd.isPending,
    startEdit: () => {
      if (!q.data) return;
      setError(null);
      setForm(formFrom(q.data));
    },
    cancel: () => {
      setForm(null);
      setError(null);
    },
    save: () => {
      if (!form || !canSave) return;
      upd.mutate({
        data: {
          enabled: form.enabled,
          offering: form.offering.trim(),
          confirmed: form.enabled ? form.confirmed : false,
        },
      });
    },
  };
}
export type AutomationCtl = ReturnType<typeof useSdrAutomation>;
