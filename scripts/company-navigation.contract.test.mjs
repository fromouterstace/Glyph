import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(
  new URL('../artifacts/glyph/src/components/app-routes.tsx', import.meta.url),
  'utf8',
);
const shell = readFileSync(
  new URL('../artifacts/glyph/src/components/shell.tsx', import.meta.url),
  'utf8',
);
function assertCompanies(source, navigation) {
  for (const [component, path] of [
    ['Companies', '/companies'],
    ['CompanyDetail', '/companies/:companyId'],
  ]) {
    assert.ok(
      source.includes(`const ${component}Route = wrap(${component}Page)`),
    );
    assert.ok(
      source
        .replace(/\s+/g, ' ')
        .includes(`<Route path="${path}" component={${component}Route}`),
    );
  }
  assert.match(source, /CompaniesPage = lazy\(/);
  assert.match(source, /CompanyDetailPage = lazy\(/);
  assert.match(navigation, /href: '\/companies', label: 'Companies'/);
}
test('company list and details are navigable lazy routes behind the sign-in wall', () => {
  assertCompanies(app, shell);
});
test('losing company routes, their protection or navigation fails the gate', () => {
  for (const broken of [
    app.replace('wrap(CompaniesPage)', 'CompaniesPage'),
    app.replace('wrap(CompanyDetailPage)', 'CompanyDetailPage'),
    app.replace('path="/companies/:companyId"', 'path="/missing"'),
  ]) {
    assert.notEqual(broken, app);
    assert.throws(() => assertCompanies(broken, shell));
  }
  assert.throws(() =>
    assertCompanies(
      app,
      shell.replace("href: '/companies'", "href: '/missing'"),
    ),
  );
});
