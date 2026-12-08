import { useEffect } from 'react';
import { EditorContent, useEditorState } from '@tiptap/react';
import { useRichEmailEditor } from '@/hooks/use-rich-email-editor';
import {
  FONT_FAMILIES,
  FONT_SIZES,
  normalizeLinkUrl,
  plainTextToHtml,
  richDocumentToText,
} from '@/lib/rich-email-content';
import { RichEmailToolbar } from './rich-email-editor/toolbar';
import type { RichEmailEditorProps } from './rich-email-editor/types';

export {
  FONT_FAMILIES,
  FONT_SIZES,
  normalizeLinkUrl,
  plainTextToHtml,
  richDocumentToText,
};
export type { RichEmailEditorProps };

/**
 * Rich HTML email body editor. Initializes once per mount; key the parent
 * session to reset. Reports (html, text); empty document reports html ''.
 */
export function RichEmailEditor(props: RichEmailEditorProps) {
  const editor = useRichEmailEditor(props);
  const empty = useEditorState({
    editor,
    selector: ({ editor: current }) => current?.isEmpty ?? true,
  });
  const disabled = !!props.disabled;
  useEffect(() => {
    if (editor && editor.isEditable === disabled)
      editor.setEditable(!disabled, false);
  }, [editor, disabled]);
  return (
    <div className="bg-card" data-testid="rich-email-editor">
      {editor && <RichEmailToolbar editor={editor} disabled={disabled} />}
      <div className="relative">
        {empty && (
          <span className="pointer-events-none absolute left-5 top-4 text-sm text-muted-foreground">
            {props.placeholder ?? 'Write your message'}
          </span>
        )}
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

export default RichEmailEditor;
