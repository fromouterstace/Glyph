import {
  createElement,
  useMemo,
  type CSSProperties,
  type ReactNode,
} from 'react';

const allowedTags = new Set([
  'a',
  'b',
  'br',
  'div',
  'em',
  'i',
  'li',
  'ol',
  'p',
  's',
  'span',
  'strong',
  'u',
  'ul',
]);
const blockedTags = new Set([
  'embed',
  'iframe',
  'math',
  'noscript',
  'object',
  'script',
  'style',
  'svg',
  'template',
]);

function safeStyle(element: HTMLElement): CSSProperties | undefined {
  const declarations = element.style;
  const style: CSSProperties = {};
  const family = declarations.fontFamily;
  const size = declarations.fontSize;
  const color = declarations.color;
  const align = declarations.textAlign;
  const decoration = declarations.textDecoration;
  const weight = declarations.fontWeight;
  const fontStyle = declarations.fontStyle;

  if (/^[a-zA-Z0-9 ,'"-]{1,100}$/.test(family)) style.fontFamily = family;
  if (/^(?:[1-9]|[1-8][0-9]|9[0-6])(?:px|pt)$/.test(size))
    style.fontSize = size;
  if (/^#[0-9a-fA-F]{3,8}$/.test(color) || /^rgb\(/.test(color))
    style.color = color;
  if (['left', 'center', 'right', 'justify'].includes(align))
    style.textAlign = align as CSSProperties['textAlign'];
  if (['underline', 'line-through'].includes(decoration))
    style.textDecoration = decoration;
  if (/^(bold|[1-9]00)$/.test(weight)) style.fontWeight = weight;
  if (fontStyle === 'italic') style.fontStyle = fontStyle;

  return Object.keys(style).length ? style : undefined;
}

function safeHref(raw: string | null): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (
      !['http:', 'https:', 'mailto:'].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function renderNode(node: Node, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (!(node instanceof Element)) return null;

  const tag = node.tagName.toLowerCase();
  if (blockedTags.has(tag)) return null;
  const children = Array.from(node.childNodes).map((child, index) =>
    renderNode(child, `${key}.${index}`),
  );
  if (!allowedTags.has(tag)) return children;

  const props: Record<string, unknown> = { key };
  const style = safeStyle(node as HTMLElement);
  if (style) props.style = style;
  if (tag === 'a') {
    const href = safeHref(node.getAttribute('href'));
    if (href) {
      props.href = href;
      if (!href.startsWith('mailto:')) {
        props.target = '_blank';
        props.rel = 'noopener noreferrer';
      }
    }
    const title = node.getAttribute('title');
    if (title) props.title = title.slice(0, 500);
  }
  return createElement(tag, props, ...children);
}

function parseEmailHtml(html: string): ReactNode[] {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  return Array.from(parsed.body.childNodes).map((node, index) =>
    renderNode(node, String(index)),
  );
}

export function EmailHtmlPreview({ html }: { html: string }) {
  const content = useMemo(() => parseEmailHtml(html), [html]);
  return (
    <div
      className="glyph-rte glyph-email-preview text-sm leading-relaxed outline-none"
      role="document"
      aria-label="Email body"
      contentEditable={false}
    >
      {content}
    </div>
  );
}
