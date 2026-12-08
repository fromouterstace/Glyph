export type RichEmailEditorProps = {
  value: string;
  plainText?: string;
  onChange: (html: string, text: string) => void;
  disabled?: boolean;
  placeholder?: string;
  insert?: {
    id: string;
    text: string;
    introduction?: string;
    links?: { label: string; url: string }[];
    closing?: string;
  };
  /** Inserts literal text at the current selection (replacing it). */
  inlineInsert?: { id: string; text: string };
};
