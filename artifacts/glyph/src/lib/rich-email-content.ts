export const FONT_FAMILIES = [
  { label: 'Default', value: '' },
  { label: 'Sans', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Serif', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Mono', value: '"Courier New", Courier, monospace' },
];

export const FONT_SIZES = ['', '12px', '14px', '16px', '18px', '24px'];

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Converts legacy plain text into paragraph HTML (escaped). */
export function plainTextToHtml(text: string): string {
  if (!text) return '';
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function normalizeLinkUrl(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    if (u.username || u.password) return null;
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

export type RichDocumentNode = {
  type?: string;
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: RichDocumentNode[];
};

export function richDocumentToText(node: RichDocumentNode): string {
  if (node.type === 'text') {
    const value = node.text ?? '';
    const url = node.marks?.find((mark) => mark.type === 'link')?.attrs?.href;
    return typeof url === 'string' && url !== value
      ? `${value} (${url})`
      : value;
  }
  if (node.type === 'hardBreak') return '\n';
  const children = node.content ?? [];
  const text = children.map(richDocumentToText).join('');
  return ['paragraph', 'heading', 'listItem'].includes(node.type ?? '')
    ? `${text}\n`
    : text;
}
