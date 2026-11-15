import { useState } from 'react';
import {
  useGetSettings,
  useUpdateSettings,
  type SettingsInput,
} from '@workspace/api-client-react';
import { errorText, useInvalidateAll, useSession } from '@/lib/glyph';
import { validTrackingOrigin } from '@/lib/tracking-origin';
import { useToast } from '@/hooks/use-toast';

/** Keep user edits independent of polling; share one save/validation lifecycle. */
export function useSettingsEditor() {
  const { isSignedIn } = useSession();
  const s = useGetSettings({ query: { refetchInterval: 30_000 } });
  const upd = useUpdateSettings();
  const invalidate = useInvalidateAll();
  const { toast } = useToast();
  const [edits, setForm] = useState<SettingsInput | null>(null);
  const saved = s.data ? editableSettings(s.data) : null;
  const form = edits ?? saved;
  const readOnly = s.data?.readOnly ?? !isSignedIn;
  const locked = !isSignedIn || readOnly;
  const url = form?.trackingBaseUrl.trim() ?? '';
  const urlBad = !validTrackingOrigin(url, window.location.origin);
  const dirty =
    !!form &&
    !!saved &&
    (Object.keys(form) as (keyof SettingsInput)[]).some(
      (key) => form[key] !== saved[key],
    );
  const save = () => {
    if (!form || urlBad) return;
    upd.mutate(
      { data: { ...form, trackingBaseUrl: url.replace(/\/$/, '') } },
      {
        onSuccess: (r) => {
          setForm(editableSettings(r));
          invalidate();
          toast({ title: 'Settings saved' });
        },
        onError: (e) =>
          toast({
            title: 'Could not save',
            description: errorText(e),
            variant: 'destructive',
          }),
      },
    );
  };
  const set = <K extends keyof SettingsInput>(k: K, v: SettingsInput[K]) => {
    if (form) setForm({ ...form, [k]: v });
  };
  return {
    isSignedIn,
    s,
    upd,
    form,
    readOnly,
    locked,
    urlBad,
    dirty,
    save,
    set,
  };
}

function editableSettings({
  readOnly: _readOnly,
  emailAlertStatus: _emailAlertStatus,
  ...settings
}: SettingsInput & {
  readOnly?: boolean;
  emailAlertStatus?: string;
}): SettingsInput {
  return {
    ...settings,
    emailAlerts: settings.emailAlerts ?? false,
    notifyReplies: settings.notifyReplies ?? true,
  };
}
