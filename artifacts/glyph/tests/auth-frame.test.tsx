import { expect, it } from 'vitest';
import { isEmbeddedAuthWindow } from '../src/lib/auth-frame';

it('recognizes a normal top-level browser window', () => {
  expect(isEmbeddedAuthWindow({ self: window, top: window })).toBe(false);
});

it('recognizes an iframe and an unavailable parent window', () => {
  const parent = {} as Window;
  expect(isEmbeddedAuthWindow({ self: window, top: parent })).toBe(true);
  expect(isEmbeddedAuthWindow({ self: window, top: null })).toBe(true);
});

it('fails closed when frame inspection throws a cross-origin security error', () => {
  const framed = {
    self: window,
    get top(): Window {
      throw new DOMException('Cross-origin access blocked', 'SecurityError');
    },
  };
  expect(isEmbeddedAuthWindow(framed)).toBe(true);
});

it('inspects the real browser window when no test context is supplied', () => {
  expect(isEmbeddedAuthWindow()).toBe(window.self !== window.top);
});
