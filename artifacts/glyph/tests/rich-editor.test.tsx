import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import {
  RichEmailEditor,
  normalizeLinkUrl,
  plainTextToHtml,
  FONT_FAMILIES,
} from '@/components/rich-email-editor';
import { EmailHtmlPreview } from '@/components/email-html-preview';

const editor = () =>
  (screen.getByTestId('input-body') as HTMLElement & { editor: Editor }).editor;
const click = (id: string) => fireEvent.click(screen.getByTestId(id));
beforeEach(() => {
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value: () => [],
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
    }),
  });
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => null,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('opens read-only message links safely and preserves separate lines', () => {
  render(
    <EmailHtmlPreview html='<div>test</div><div><br><a href="https://example.org/offer">link</a></div>' />,
  );
  const link = screen.getByRole('link', { name: 'link' });
  expect(link.getAttribute('href')).toBe('https://example.org/offer');
  expect(link.getAttribute('rel')).toContain('noopener');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.closest('div')).not.toBe(screen.getByText('test').closest('div'));
  expect(screen.getByRole('document').querySelector('br')).not.toBeNull();
  // Read-only ProseMirror leaves native anchor navigation to the browser.
  expect(fireEvent.click(link)).toBe(true);
});
it('renders saved formatting read-only and follows fresh server content without an editing toolbar', () => {
  const view = render(
    <EmailHtmlPreview html="<p><strong>Saved formatting</strong></p>" />,
  );
  expect(screen.getByText('Saved formatting').tagName).toBe('STRONG');
  expect(screen.queryByTestId('toolbar-body-format')).toBeNull();
  expect(screen.getByRole('document').getAttribute('contenteditable')).toBe(
    'false',
  );
  view.rerender(<EmailHtmlPreview html="<p><em>Updated formatting</em></p>" />);
  expect(screen.getByText('Updated formatting').tagName).toBe('EM');
});
it('renders only safe email markup and drops unsafe links and active content', () => {
  render(
    <EmailHtmlPreview
      html={
        '<p onclick="run()" style="font-size:18px;color:#123;background-image:url(javascript:bad)">safe</p><a href="javascript:alert(1)">bad link</a><script>run()</script><iframe src="https://evil.example"></iframe>'
      }
    />,
  );
  expect(screen.getByText('safe').getAttribute('style')).toContain(
    'font-size: 18px',
  );
  expect(screen.getByText('safe').hasAttribute('onclick')).toBe(false);
  expect(screen.getByText('safe').getAttribute('style')).not.toContain(
    'background',
  );
  expect(screen.getByText('bad link').closest('a')?.hasAttribute('href')).toBe(
    false,
  );
  expect(screen.queryByText('run()')).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
});
it('applies bold, italic, underline, font and size without changing plain text', () => {
  const changed = vi.fn();
  render(<RichEmailEditor value="<p>Hello</p>" onChange={changed} />);
  act(() => {
    editor().commands.selectAll();
  });
  click('button-format-bold');
  click('button-format-italic');
  click('button-format-underline');
  fireEvent.change(screen.getByTestId('select-font-family'), {
    target: { value: FONT_FAMILIES[1].value },
  });
  fireEvent.change(screen.getByTestId('select-font-size'), {
    target: { value: '18px' },
  });
  expect(editor().getHTML()).toMatch(/<strong>/);
  expect(editor().getHTML()).toMatch(/<em>/);
  expect(editor().getHTML()).toMatch(/<u>/);
  expect(editor().getHTML()).toMatch(/font-size: 18px/);
  expect(editor().getHTML()).toMatch(/font-family:/);
  expect(changed.mock.lastCall?.[1]).toBe('Hello');
});
it('supports lists, alignment, undo and redo', () => {
  render(<RichEmailEditor value="<p>Hello</p>" onChange={vi.fn()} />);
  act(() => {
    editor().commands.selectAll();
  });
  click('button-list-bullet');
  expect(editor().getHTML()).toContain('<ul>');
  click('button-align-center');
  expect(editor().getHTML()).toContain('text-align: center');
  const formatted = editor().getHTML();
  click('button-undo');
  expect(editor().getHTML()).not.toBe(formatted);
  click('button-redo');
  expect(editor().getHTML()).toBe(formatted);
});

it('inserts selected calendar times into the rich draft without replacing its text', () => {
  render(
    <RichEmailEditor
      value="<p>Would any of these times work?</p>"
      onChange={vi.fn()}
      insert={{
        id: 'availability-1',
        text: 'Here are a few times:\n• Mon, Nov 16, 9:00 AM–9:30 AM',
      }}
    />,
  );
  expect(editor().getText()).toContain('Would any of these times work?');
  expect(editor().getText()).toContain('Mon, Nov 16, 9:00 AM–9:30 AM');
});
it('inserts clickable booking times and retains their URLs in plain-text email', () => {
  const changed = vi.fn();
  const url = `https://glyph.rocks/book/${'A'.repeat(43)}?slot=2026-11-16T17%3A00%3A00.000Z`;
  render(
    <RichEmailEditor
      value="<p>Existing draft</p>"
      onChange={changed}
      insert={{
        id: 'booking-1',
        text: 'Book a time',
        introduction: 'Choose a time',
        links: [{ label: 'Monday 9 AM', url }],
        closing: 'Confirm to receive an invitation.',
      }}
    />,
  );
  expect(editor().getText()).toContain('Existing draft');
  expect(
    screen.getByRole('link', { name: 'Monday 9 AM' }).getAttribute('href'),
  ).toBe(url);
  expect(changed).toHaveBeenLastCalledWith(
    expect.stringContaining('href='),
    expect.stringContaining(url),
  );
});
it('inserts a link on selected text and rejects unsafe destinations', () => {
  vi.spyOn(window, 'prompt').mockReturnValue('https://example.org/offer');
  render(<RichEmailEditor value="<p>Hello</p>" onChange={vi.fn()} />);
  act(() => {
    editor().commands.selectAll();
  });
  click('button-format-link');
  expect(editor().getHTML()).toContain('href="https://example.org/offer"');
  expect(editor().getText()).toBe('Hello');
  expect(normalizeLinkUrl('javascript:alert(1)')).toBeNull();
  expect(normalizeLinkUrl('https://user:password@example.org')).toBeNull();
  expect(normalizeLinkUrl('example.org')).toBe('https://example.org/');
  expect(normalizeLinkUrl('mailto:sender@example.org')).toBe(
    'mailto:sender@example.org',
  );
});
it('preserves local content across polling and resets only on a new session key', () => {
  const changed = vi.fn();
  const view = render(
    <RichEmailEditor key="first" value="<p>Saved</p>" onChange={changed} />,
  );
  act(() => {
    editor().commands.setContent('<p><strong>Unsaved</strong></p>');
  });
  view.rerender(
    <RichEmailEditor key="first" value="<p>Polled</p>" onChange={changed} />,
  );
  expect(editor().getHTML()).toContain('<strong>Unsaved</strong>');
  view.rerender(
    <RichEmailEditor
      key="second"
      value="<p>Different message</p>"
      onChange={changed}
    />,
  );
  expect(editor().getText()).toBe('Different message');
});
it('escapes legacy text, strips unsupported active markup and disables editing', () => {
  expect(plainTextToHtml('<b>plain</b>\nnext\n\nlast')).toBe(
    '<p>&lt;b&gt;plain&lt;/b&gt;<br>next</p><p>last</p>',
  );
  const view = render(
    <RichEmailEditor
      value="<p>Hello<img src=x onerror=bad()></p><script>bad()</script>"
      onChange={vi.fn()}
    />,
  );
  expect(editor().getHTML()).not.toMatch(/img|onerror|script/);
  view.rerender(<RichEmailEditor value="" disabled onChange={vi.fn()} />);
  expect(screen.getByTestId('input-body').getAttribute('contenteditable')).toBe(
    'false',
  );
  expect(
    (screen.getByTestId('button-format-bold') as HTMLButtonElement).disabled,
  ).toBe(true);
});
