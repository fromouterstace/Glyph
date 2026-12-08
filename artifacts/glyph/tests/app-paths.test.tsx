import { expect, it } from 'vitest';
import { basePath, stripBase } from '@/lib/app-paths';

it('preserves root paths and strips only the configured app prefix', () => {
  expect(stripBase('/sign-in')).toBe('/sign-in');

  if (!basePath) {
    expect(stripBase('/')).toBe('/');
    return;
  }

  expect(stripBase(basePath)).toBe('/');
  expect(stripBase(`${basePath}/authorize?state=opaque`)).toBe(
    '/authorize?state=opaque',
  );
  expect(stripBase(`${basePath}-alias/path`)).toBe(`${basePath}-alias/path`);
});
