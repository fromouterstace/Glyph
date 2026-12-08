import { useEffect, useRef, useState } from 'react';
import { useEditor, type Editor } from '@tiptap/react';
import { inlineTextContent } from '@/lib/salesforce-fields';
import { plainTextToHtml, richDocumentToText } from '@/lib/rich-email-content';
import { createRichEmailExtensions } from '@/components/rich-email-editor/extensions';
import type { RichEmailEditorProps } from '@/components/rich-email-editor/types';

function emit(editor: Editor, onChange: RichEmailEditorProps['onChange']) {
  onChange(
    editor.isEmpty ? '' : editor.getHTML(),
    richDocumentToText(editor.getJSON()).trimEnd(),
  );
}

export function useRichEmailEditor(props: RichEmailEditorProps) {
  const { value, plainText, onChange, disabled, placeholder, insert } = props;
  const lastInsert = useRef<string | null>(null);
  // Captured once: later prop rerenders never overwrite user edits.
  const [initial] = useState(() => value || plainTextToHtml(plainText ?? ''));
  const editor = useEditor({
    extensions: createRichEmailExtensions(),
    content: initial,
    editable: !disabled,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Message body',
        'data-testid': 'input-body',
        'data-placeholder': placeholder ?? 'Write your message',
        class:
          'glyph-rte max-h-[320px] min-h-[180px] overflow-y-auto px-5 py-4 text-sm leading-relaxed outline-none',
      },
    },
    onUpdate: ({ editor }) => emit(editor, onChange),
  });
  useEffect(() => {
    if (!editor || !insert || lastInsert.current === insert.id) return;
    lastInsert.current = insert.id;
    const content =
      insert.links?.length && insert.introduction && insert.closing
        ? [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: insert.introduction }],
            },
            ...insert.links.map((link) => ({
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: link.label,
                  marks: [{ type: 'link', attrs: { href: link.url } }],
                },
              ],
            })),
            {
              type: 'paragraph',
              content: [{ type: 'text', text: insert.closing }],
            },
          ]
        : insert.text.split('\n').map((line) => ({
            type: 'paragraph',
            ...(line ? { content: [{ type: 'text', text: line }] } : {}),
          }));
    editor.chain().focus('end').insertContent(content).run();
  }, [editor, insert]);
  useInlineInsert(editor, props.inlineInsert);
  return editor;
}

function useInlineInsert(
  editor: Editor | null,
  insert: RichEmailEditorProps['inlineInsert'],
) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!editor || !insert || last.current === insert.id) return;
    last.current = insert.id;
    const content = inlineTextContent(insert.text);
    if (!content.length) return;
    // focus() without a position restores the saved selection/caret.
    editor.chain().focus().insertContent(content).run();
  }, [editor, insert]);
}
