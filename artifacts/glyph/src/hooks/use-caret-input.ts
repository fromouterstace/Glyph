import { useRef } from 'react';
import { spliceAt } from '@/lib/salesforce-fields';

/**
 * Remembers the caret/selection of a text input even after focus moves to
 * an insertion panel, and splices text there.
 */
export function useCaretInput() {
  const ref = useRef<HTMLInputElement>(null);
  const selection = useRef<{ start: number; end: number } | null>(null);
  const remember = () => {
    const el = ref.current;
    if (!el) return;
    selection.current = {
      start: el.selectionStart ?? el.value.length,
      end: el.selectionEnd ?? el.value.length,
    };
  };
  const track = {
    ref,
    onSelect: remember,
    onKeyUp: remember,
    onMouseUp: remember,
    onBlur: remember,
  };
  /** Returns the next value, or null if it would exceed max. */
  const splice = (value: string, text: string, max?: number) => {
    const at = selection.current ?? { start: value.length, end: value.length };
    const next = spliceAt(value, at, text, max);
    if (!next) return null;
    selection.current = { start: next.caret, end: next.caret };
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
    return next.value;
  };
  return { track, splice };
}
