import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetTrackingPrivacyQueryKey,
  useEraseContactTrackingData,
  useGetTrackingPrivacy,
  useSetTrackingOptOut,
  useUpdateTrackingPrivacy,
  type TrackingPrivacy,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorText } from '@/lib/glyph';

const list = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

function SettingsForm({ settings }: { settings: TrackingPrivacy }) {
  const client = useQueryClient();
  const save = useUpdateTrackingPrivacy();
  const [capture, setCapture] = useState(settings.captureNetwork);
  const [days, setDays] = useState(String(settings.retentionDays));
  const [emails, setEmails] = useState(settings.internalEmails.join(', '));
  const [networks, setNetworks] = useState(
    settings.internalNetworks.join(', '),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      {
        data: {
          captureNetwork: capture,
          retentionDays: Number(days),
          internalEmails: list(emails),
          internalNetworks: list(networks),
        },
      },
      {
        onSuccess: (data) =>
          client.setQueryData(getGetTrackingPrivacyQueryKey(), data),
      },
    );
  };
  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={capture}
          onChange={(event) => setCapture(event.target.checked)}
        />
        Save IP address and browser details
      </label>
      <label>
        Days to keep them
        <Input
          type="number"
          min={1}
          max={365}
          value={days}
          onChange={(event) => setDays(event.target.value)}
        />
      </label>
      <label>
        Test accounts (comma separated)
        <Input
          value={emails}
          onChange={(event) => setEmails(event.target.value)}
        />
      </label>
      <label>
        Excluded networks (IP or CIDR)
        <Input
          value={networks}
          onChange={(event) => setNetworks(event.target.value)}
        />
      </label>
      <Button type="submit" disabled={save.isPending}>
        Save privacy settings
      </Button>
      {save.isError && (
        <p className="text-destructive">{errorText(save.error)}</p>
      )}
    </form>
  );
}

function ContactControls({ optOuts }: { optOuts: string[] }) {
  const client = useQueryClient();
  const optOut = useSetTrackingOptOut();
  const erase = useEraseContactTrackingData();
  const [email, setEmail] = useState('');
  const change = (address: string, optedOut: boolean) =>
    optOut.mutate(
      { data: { email: address, optedOut } },
      {
        onSuccess: (data) =>
          client.setQueryData(getGetTrackingPrivacyQueryKey(), data),
      },
    );
  return (
    <div className="space-y-2">
      <label>
        Contact email
        <Input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={!email || optOut.isPending}
          onClick={() => change(email, true)}
        >
          Stop tracking opens and clicks
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!email || erase.isPending}
          onClick={() => {
            if (
              window.confirm(
                'Permanently clear saved IP, browser and network details for this contact? Event counts are kept.',
              )
            )
              erase.mutate({ data: { email } });
          }}
        >
          Clear tracking details
        </Button>
      </div>
      {erase.data && (
        <p>Cleared details on {erase.data.eventsCleared} events.</p>
      )}
      {(erase.isError || optOut.isError) && (
        <p className="text-destructive">
          {errorText(erase.error ?? optOut.error)}
        </p>
      )}
      {optOuts.map((address) => (
        <p key={address}>
          {address}{' '}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => change(address, false)}
          >
            Resume tracking
          </Button>
        </p>
      ))}
    </div>
  );
}

export function EngagementPrivacy() {
  const privacy = useGetTrackingPrivacy();
  return (
    <details className="border-t border-border pt-3 text-sm">
      <summary className="cursor-pointer font-medium">
        Tracking privacy and exclusions
      </summary>
      {privacy.data ? (
        <div className="mt-3 space-y-5">
          <SettingsForm settings={privacy.data} />
          <ContactControls optOuts={privacy.data.optOuts} />
        </div>
      ) : (
        <p className="mt-2">
          {privacy.isError ? errorText(privacy.error) : 'Loading…'}
        </p>
      )}
    </details>
  );
}
