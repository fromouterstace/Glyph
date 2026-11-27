import { useState } from 'react';
import { useCaretInput } from '@/hooks/use-caret-input';
import {
  subjectText,
  type FieldTarget,
  type InlineInsertion,
  type RecordSource,
} from '@/lib/salesforce-fields';

/**
 * Web compose field insertion: one chosen record per session, values become
 * literal draft text. Never touches recipients or previously inserted copy.
 */
export function useComposeFields({
  subject,
  reply,
  setSubject,
  onEdit,
}: {
  subject: string;
  reply: boolean;
  setSubject: (value: string) => void;
  onEdit: () => void;
}) {
  const [source, setSource] = useState<RecordSource | null>(null);
  const [insertion, setInsertion] = useState<InlineInsertion | null>(null);
  const caret = useCaretInput();
  const insert = (target: FieldTarget, text: string) => {
    if (target === 'body') {
      setInsertion({ id: crypto.randomUUID(), text });
      onEdit();
      return null;
    }
    if (reply) return 'Reply subjects stay unchanged.';
    const next = caret.splice(subject, subjectText(text), 200);
    if (next === null)
      return 'That value would make the subject longer than 200 characters. Nothing was inserted.';
    setSubject(next);
    onEdit();
    return null;
  };
  return {
    source,
    setSource,
    insertion,
    insert,
    subjectTrack: caret.track,
    targets: [
      {
        id: 'subject' as const,
        label: 'Subject',
        blocked: reply
          ? 'Reply subjects stay unchanged; insert into the body instead.'
          : null,
      },
      { id: 'body' as const, label: 'Body' },
    ],
  };
}
