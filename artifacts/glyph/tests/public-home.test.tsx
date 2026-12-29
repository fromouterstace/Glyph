// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PublicHome } from '../src/components/public-home';

afterEach(cleanup);

test('the example pixel starts on Opened and loops, announcing each step', () => {
  const { container } = render(<PublicHome />);
  const live = container.querySelector('[aria-live="polite"]')!;
  const pixel = screen.getByRole('button');
  expect(pixel.getAttribute('aria-label')).toBe(
    'Opened, Tuesday, 9:42 AM. Show the next moment',
  );
  expect(live.textContent).toBe('');
  for (const step of [
    'Opened again, Wednesday, 8:05 AM',
    'Sent, Tuesday, 9:14 AM',
    'Opened, Tuesday, 9:42 AM',
  ]) {
    fireEvent.click(pixel);
    expect(live.textContent).toBe(step);
  }
});

test('one heading, the listed example opens and only public destinations', () => {
  const { container } = render(<PublicHome />);
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(screen.getByRole('img').getAttribute('aria-label')).toContain(
    'Friday at 10 AM and 11 AM',
  );
  expect(container.querySelectorAll('[data-opened]')).toHaveLength(6);
  expect(
    screen.getAllByRole('link').map((link) => link.getAttribute('href')),
  ).toEqual(['/', '/sign-in', '/sign-up', '/sign-up', '/sign-in']);
});
