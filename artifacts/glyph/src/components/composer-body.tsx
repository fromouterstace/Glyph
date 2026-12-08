import type { MessageInput } from '@workspace/api-client-react';
import { RichEmailEditor } from './rich-email-editor';
import { messageTooLong, type ComposerInsertion } from '@/lib/composer-form';

export { messageTooLong } from '@/lib/composer-form';
export type { ComposerInsertion } from '@/lib/composer-form';

export function ComposerBody({
  form,
  onChange,
  disabled,
  insert,
  inlineInsert,
}: {
  form: MessageInput;
  onChange: (html: string, text: string) => void;
  disabled: boolean;
  insert?: ComposerInsertion | null;
  inlineInsert?: { id: string; text: string } | null;
}) {
  return (
    <>
      <RichEmailEditor
        value={form.bodyHtml ?? ''}
        plainText={form.body}
        onChange={onChange}
        disabled={disabled}
        insert={insert ?? undefined}
        inlineInsert={inlineInsert ?? undefined}
        placeholder="Write your message"
      />
      {messageTooLong(form) && (
        <p role="alert" className="px-5 py-2 text-xs text-destructive">
          The message is too long. Keep both text and formatting within 50,000
          characters.
        </p>
      )}
    </>
  );
}
