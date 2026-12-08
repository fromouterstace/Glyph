import type { ReactNode } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Link2,
  List,
  ListOrdered,
  Redo2,
  RemoveFormatting,
  Underline,
  Undo2,
} from 'lucide-react';
import {
  FONT_FAMILIES,
  FONT_SIZES,
  normalizeLinkUrl,
} from '@/lib/rich-email-content';

function useToolbarState(editor: Editor) {
  return useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      link: e.isActive('link'),
      align: (['center', 'right'].find((a) => e.isActive({ textAlign: a })) ??
        'left') as string,
      font:
        (e.getAttributes('textStyle').fontFamily as string | undefined) ?? '',
      size: (e.getAttributes('textStyle').fontSize as string | undefined) ?? '',
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
}

type ToolbarState = ReturnType<typeof useToolbarState>;

type ButtonProps = {
  label: string;
  testId: string;
  active?: boolean;
  disabled?: boolean;
  onRun: () => void;
  children: ReactNode;
};

function ToolButton({
  label,
  testId,
  active,
  disabled,
  onRun,
  children,
}: ButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active === undefined ? undefined : active}
      data-testid={testId}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onRun}
      className={`inline-flex size-7 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-35 ${active ? 'bg-accent text-accent-foreground' : ''}`}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span aria-hidden className="mx-1 h-4 w-px bg-border" />;
}

type SelectProps = {
  label: string;
  testId: string;
  value: string;
  disabled?: boolean;
  options: { label: string; value: string }[];
  onPick: (value: string) => void;
};

function ToolSelect({
  label,
  testId,
  value,
  disabled,
  options,
  onPick,
}: SelectProps) {
  const known = options.some((option) => option.value === value);
  return (
    <select
      aria-label={label}
      title={label}
      data-testid={testId}
      value={known ? value : ''}
      disabled={disabled}
      onChange={(event) => onPick(event.target.value)}
      className="h-7 rounded-sm border border-border bg-card px-1.5 font-mono text-[11px] text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-40"
    >
      {options.map((option) => (
        <option key={option.label} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function promptLink(editor: Editor) {
  const prev = (editor.getAttributes('link').href as string | undefined) ?? '';
  const raw = window.prompt('Link URL (leave empty to remove)', prev);
  if (raw === null) return;
  const chain = editor.chain().focus().extendMarkRange('link');
  if (!raw.trim()) {
    chain.unsetLink().run();
    return;
  }
  const href = normalizeLinkUrl(raw);
  if (!href) {
    window.alert('Use an http, https, or mailto link.');
    return;
  }
  if (editor.state.selection.empty && !editor.isActive('link')) {
    editor
      .chain()
      .focus()
      .insertContent({
        type: 'text',
        text: href,
        marks: [{ type: 'link', attrs: { href } }],
      })
      .run();
    return;
  }
  chain.setLink({ href }).run();
}

type GroupProps = {
  editor: Editor;
  state: ToolbarState;
  disabled: boolean;
};

function MarkGroup({ editor, state, disabled }: GroupProps) {
  const command = () => editor.chain().focus();
  return (
    <>
      <ToolButton
        label="Bold"
        testId="button-format-bold"
        active={state.bold}
        disabled={disabled}
        onRun={() => command().toggleBold().run()}
      >
        <Bold className="size-3.5" />
      </ToolButton>
      <ToolButton
        label="Italic"
        testId="button-format-italic"
        active={state.italic}
        disabled={disabled}
        onRun={() => command().toggleItalic().run()}
      >
        <Italic className="size-3.5" />
      </ToolButton>
      <ToolButton
        label="Underline"
        testId="button-format-underline"
        active={state.underline}
        disabled={disabled}
        onRun={() => command().toggleUnderline().run()}
      >
        <Underline className="size-3.5" />
      </ToolButton>
      <ToolButton
        label="Link"
        testId="button-format-link"
        active={state.link}
        disabled={disabled}
        onRun={() => promptLink(editor)}
      >
        <Link2 className="size-3.5" />
      </ToolButton>
    </>
  );
}

function FontGroup({ editor, state, disabled }: GroupProps) {
  const pickFont = (value: string) => {
    const command = editor.chain().focus();
    (value ? command.setFontFamily(value) : command.unsetFontFamily()).run();
  };
  const pickSize = (value: string) => {
    const command = editor.chain().focus();
    (value ? command.setFontSize(value) : command.unsetFontSize()).run();
  };
  const sizes = FONT_SIZES.map((value) => ({
    label: value ? value.replace('px', '') : 'Size',
    value,
  }));
  return (
    <>
      <ToolSelect
        label="Font family"
        testId="select-font-family"
        value={state.font}
        disabled={disabled}
        options={FONT_FAMILIES}
        onPick={pickFont}
      />
      <ToolSelect
        label="Font size"
        testId="select-font-size"
        value={state.size}
        disabled={disabled}
        options={sizes}
        onPick={pickSize}
      />
    </>
  );
}

function BlockGroup({ editor, state, disabled }: GroupProps) {
  const command = () => editor.chain().focus();
  return (
    <>
      <ToolButton
        label="Bulleted list"
        testId="button-list-bullet"
        active={state.bullet}
        disabled={disabled}
        onRun={() => command().toggleBulletList().run()}
      >
        <List className="size-3.5" />
      </ToolButton>
      <ToolButton
        label="Numbered list"
        testId="button-list-ordered"
        active={state.ordered}
        disabled={disabled}
        onRun={() => command().toggleOrderedList().run()}
      >
        <ListOrdered className="size-3.5" />
      </ToolButton>
      <Divider />
      <ToolButton
        label="Align left"
        testId="button-align-left"
        active={state.align === 'left'}
        disabled={disabled}
        onRun={() => command().setTextAlign('left').run()}
      >
        <AlignLeft className="size-3.5" />
      </ToolButton>
      <ToolButton
        label="Align center"
        testId="button-align-center"
        active={state.align === 'center'}
        disabled={disabled}
        onRun={() => command().setTextAlign('center').run()}
      >
        <AlignCenter className="size-3.5" />
      </ToolButton>
      <ToolButton
        label="Align right"
        testId="button-align-right"
        active={state.align === 'right'}
        disabled={disabled}
        onRun={() => command().setTextAlign('right').run()}
      >
        <AlignRight className="size-3.5" />
      </ToolButton>
    </>
  );
}

function HistoryGroup({ editor, state, disabled }: GroupProps) {
  const command = () => editor.chain().focus();
  return (
    <>
      <ToolButton
        label="Clear formatting"
        testId="button-clear-formatting"
        disabled={disabled}
        onRun={() =>
          command().unsetAllMarks().unsetTextAlign().clearNodes().run()
        }
      >
        <RemoveFormatting className="size-3.5" />
      </ToolButton>
      <ToolButton
        label="Undo"
        testId="button-undo"
        disabled={disabled || !state.canUndo}
        onRun={() => command().undo().run()}
      >
        <Undo2 className="size-3.5" />
      </ToolButton>
      <ToolButton
        label="Redo"
        testId="button-redo"
        disabled={disabled || !state.canRedo}
        onRun={() => command().redo().run()}
      >
        <Redo2 className="size-3.5" />
      </ToolButton>
    </>
  );
}

export function RichEmailToolbar({
  editor,
  disabled,
}: {
  editor: Editor;
  disabled: boolean;
}) {
  const state = useToolbarState(editor);
  const props = { editor, state, disabled };
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      data-testid="toolbar-body-format"
      className="flex flex-wrap items-center gap-0.5 border-b border-border bg-background/60 px-3 py-1.5"
    >
      <FontGroup {...props} />
      <Divider />
      <MarkGroup {...props} />
      <Divider />
      <BlockGroup {...props} />
      <Divider />
      <HistoryGroup {...props} />
    </div>
  );
}
