import {
  useRevealTrackingEvent,
  type EngagementEvent,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/glyph';

export const CLASS_LABELS: Record<string, string> = {
  LIKELY_HUMAN: 'Likely human (estimate)',
  LIKELY_AUTOMATED: 'Likely automated',
  PRIVACY_PROXY: 'Privacy proxy',
  SECURITY_SCANNER: 'Security scanner',
  SENDER_SELF_OPEN: 'Sender or internal',
  UNKNOWN: 'Unclassified',
};

const yesNo = (value: boolean | null) =>
  value === null ? 'Not captured' : value ? 'Yes' : 'No';

function facts(event: EngagementEvent): Array<[string, string]> {
  return [
    ['Campaign', event.campaign ?? 'None'],
    ['Contact', event.contact ?? 'Shared message'],
    ['Network', event.networkProvider ?? 'Unknown'],
    ['ASN', event.asn === null ? 'Unknown' : String(event.asn)],
    ['Network type', event.networkType ?? 'Not captured'],
    ['Proxy', yesNo(event.isProxy)],
    ['Bot', yesNo(event.isBot)],
    ['Internal', yesNo(event.isInternal)],
    [
      'Seconds after send',
      event.elapsedSecondsSinceSend === null
        ? 'Unknown'
        : String(event.elapsedSecondsSinceSend),
    ],
    ['Repeat request', event.duplicate ? 'Yes' : 'No'],
    ['Rule version', String(event.version ?? 'Not classified')],
  ];
}

export function EngagementEventDetails({ event }: { event: EngagementEvent }) {
  const reveal = useRevealTrackingEvent();
  return (
    <div
      className="space-y-3 border-t border-border bg-muted/30 p-4 text-sm"
      data-testid="panel-engagement-event"
    >
      <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {facts(event).map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs uppercase text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <ul className="list-disc pl-5">
        {event.reasons.length ? (
          event.reasons.map((reason) => <li key={reason}>{reason}</li>)
        ) : (
          <li>Recorded before classification, or details were not saved.</li>
        )}
      </ul>
      {event.hasRawDetails && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={reveal.isPending}
          onClick={() => reveal.mutate({ eventId: event.eventId })}
        >
          Show IP address and browser (logged)
        </Button>
      )}
      {reveal.data && (
        <p className="break-all font-mono text-xs">
          {reveal.data.ipAddress ?? 'Address expired'} ·{' '}
          {reveal.data.userAgent ?? 'Browser details expired'}
        </p>
      )}
      {reveal.isError && (
        <p className="text-destructive">{errorText(reveal.error)}</p>
      )}
    </div>
  );
}
