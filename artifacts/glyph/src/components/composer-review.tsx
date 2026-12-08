import type { ReactNode } from 'react';
import type { Attachment, MessageInput } from '@workspace/api-client-react';
import { RecipientReview } from '@/components/composer-recipients';
import type { RecipientText } from '@/lib/composer-recipients';

export function ComposeReview({
  form,
  files,
  recipients,
}: {
  form: MessageInput;
  files: Attachment[];
  recipients: RecipientText;
}) {
  return (
    <div className="grid grid-cols-[70px_1fr] gap-y-1.5 border border-border bg-background p-3 font-mono text-xs text-foreground">
      <RecipientReview value={recipients} />
      <span className="text-muted-foreground">SUBJECT</span>
      <span data-testid="text-confirm-subject">{form.subject}</span>
      <span className="text-muted-foreground">FILES</span>
      <span>
        {files.length ? files.map((file) => file.name).join(', ') : 'None'}
      </span>
      <span className="text-muted-foreground">GLYPH</span>
      <span>
        {form.trackOpens ? 'pixel tracking' : 'no pixel'} ·{' '}
        {form.trackClicks ? 'links tracked' : 'links untouched'}
      </span>
    </div>
  );
}

export function ComposerRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center px-3">
      <span className="w-16 shrink-0 pl-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}
