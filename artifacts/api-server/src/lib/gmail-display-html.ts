import { parseDocument } from 'htmlparser2';
import render from 'dom-serializer';
import { isTag, type ChildNode } from 'domhandler';
import { sanitizeEmailHtml } from './email-html';
import type { LabelPayload } from './gmail-label-parser';

/** Never fetch remote content or leave tracking redirects in the owner's view. */
function cleanDisplayNodes(
  nodes: ChildNode[],
  links: { token: string; url: string }[],
): ChildNode[] {
  return nodes.filter((node) => {
    if (!isTag(node)) return true;
    if (node.attribs.class?.split(/\s+/).includes('glyph-native-footer'))
      return false;
    if (node.name === 'a' && node.attribs.href) {
      try {
        const url = new URL(node.attribs.href);
        if (url.pathname.startsWith('/api/glyph/')) {
          const token = /^\/api\/glyph\/l\/([^/]+)$/.exec(url.pathname)?.[1];
          const destination = links.find((link) => link.token === token);
          if (destination) node.attribs.href = destination.url;
          else delete node.attribs.href;
        }
      } catch {
        delete node.attribs.href;
      }
    }
    node.children = cleanDisplayNodes(node.children, links);
    return true;
  });
}

export function gmailDisplayHtml(
  payload: LabelPayload | undefined,
  links: { token: string; url: string }[] = [],
  depth = 0,
): string | null {
  if (!payload || depth > 8) return null;
  if (payload.mimeType !== 'text/html' || !payload.body?.data) {
    for (const part of payload.parts ?? []) {
      const html = gmailDisplayHtml(part, links, depth + 1);
      if (html !== null) return html;
    }
    return null;
  }
  const raw = Buffer.from(payload.body.data, 'base64url').toString('utf8');
  return sanitizeDisplayDocument(raw, links);
}

function sanitizeDisplayDocument(
  raw: string,
  links: { token: string; url: string }[],
) {
  // Do not truncate HTML mid-tag or allocate an unbounded display document.
  if (raw.length > 500_000) return null;
  const document = parseDocument(raw);
  document.children = cleanDisplayNodes(document.children, links);
  const html = sanitizeEmailHtml(render(document));
  return html.length <= 50_000 ? html : null;
}
