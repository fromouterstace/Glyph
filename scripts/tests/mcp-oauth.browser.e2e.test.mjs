import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { chromium } from 'playwright';
import {
  appRequest,
  h,
  ownerOne,
  resource,
  setupMcpTestContext,
  teardownMcpTestContext,
} from './helpers/mcp-test-context.mjs';

let browser;

beforeAll(
  async () => {
    // The browser talks to a local HTTP fixture, so the isolated consent cookie
    // must not inherit the Replit Preview secure-cookie setting.
    vi.stubEnv('REPLIT_DEV_DOMAIN', '');
    await setupMcpTestContext();
    const systemChromium = '/repl/tools/bin/chromium';
    browser = await chromium.launch({
      headless: true,
      ...(process.env.GLYPH_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.GLYPH_CHROMIUM_EXECUTABLE_PATH }
        : existsSync(systemChromium)
          ? { executablePath: systemChromium }
          : {}),
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
  },
  60_000,
);

afterAll(async () => {
  if (browser) await browser.close();
  await teardownMcpTestContext();
}, 30_000);

test(
  'browser completes MCP consent, loopback callback, exchange and revocation',
  async () => {
    const callback = new URL('/callback', h.base).href;
    const registration = await appRequest('/register', {
      method: 'POST',
      body: {
        client_name: 'Browser OAuth E2E',
        redirect_uris: [callback],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      },
    });
    expect(registration.status).toBe(201);
    const clientId = (await registration.json()).client_id;
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const state = randomUUID();
    const authorization = new URL('/authorize', h.base);
    authorization.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: callback,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      resource,
      scope: 'glyph:read',
      state,
    }).toString();

    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.route('**/sign-in*', async (route) => {
        const signInUrl = new URL(route.request().url());
        const returnPath = signInUrl.searchParams.get('redirect_url') ?? '';
        expect(returnPath.startsWith('/authorize?')).toBe(true);
        expect(new URL(returnPath, h.base).origin).toBe(new URL(h.base).origin);
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: `<!doctype html><html><body>
            <h1>Isolated test sign-in</h1>
            <button id="continue" type="button">Continue as test user</button>
            <script>
              document.querySelector('#continue').addEventListener('click', () => {
                location.assign(${JSON.stringify(returnPath)});
              });
            </script>
          </body></html>`,
        });
      });
      await page.route('**/callback?*', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<!doctype html><title>OAuth callback captured</title>',
        }),
      );

      await page.goto(authorization.href, { waitUntil: 'domcontentloaded' });
      expect(new URL(page.url()).pathname).toBe('/sign-in');
      await context.setExtraHTTPHeaders({
        'x-test-user': ownerOne,
        'x-test-session': `${ownerOne}-browser-session`,
      });
      await page.getByRole('button', { name: 'Continue as test user' }).click();
      await page
        .getByRole('heading', { name: 'Connect Browser OAuth E2E to Glyph' })
        .waitFor();

      const approval = page.waitForResponse(
        (response) =>
          response.url().includes('/api/mcp/consent') &&
          response.request().method() === 'POST',
      );
      await page
        .getByRole('button', { name: 'Allow requested access' })
        .click();
      expect((await approval).status()).toBe(303);
      await page.waitForURL((url) => url.pathname === '/callback');

      const returned = new URL(page.url());
      const code = returned.searchParams.get('code');
      expect(returned.searchParams.get('state')).toBe(state);
      expect(code).toBeTruthy();

      const result = await page.evaluate(
        async ({ clientId, code, verifier, callback, resource }) => {
          const encoded = (fields) => new URLSearchParams(fields).toString();
          const tokenResponse = await fetch('/token', {
            method: 'POST',
            headers: {
              'content-type': 'application/x-www-form-urlencoded',
            },
            body: encoded({
              grant_type: 'authorization_code',
              client_id: clientId,
              code,
              code_verifier: verifier,
              redirect_uri: callback,
              resource,
            }),
          });
          const tokens = await tokenResponse.json();
          if (!tokens.access_token)
            return {
              exchangeStatus: tokenResponse.status,
              scope: '',
              revocationStatus: 0,
              revokedRequestStatus: 0,
            };

          const revocationResponse = await fetch('/revoke', {
            method: 'POST',
            headers: {
              'content-type': 'application/x-www-form-urlencoded',
            },
            body: encoded({
              client_id: clientId,
              token: tokens.access_token,
              token_type_hint: 'access_token',
            }),
          });
          const revokedRequest = await fetch('/api/mcp', {
            method: 'POST',
            headers: {
              authorization: `Bearer ${tokens.access_token}`,
              'content-type': 'application/json',
              accept: 'application/json, text/event-stream',
              'MCP-Protocol-Version': '2025-06-18',
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/list',
              params: {},
            }),
          });
          return {
            exchangeStatus: tokenResponse.status,
            scope: tokens.scope,
            revocationStatus: revocationResponse.status,
            revokedRequestStatus: revokedRequest.status,
          };
        },
        { clientId, code, verifier, callback, resource },
      );

      expect(result.exchangeStatus).toBe(200);
      expect(result.scope.split(' ')).toContain('glyph:read');
      expect(result.revocationStatus).toBe(200);
      expect(result.revokedRequestStatus).toBe(401);
    } finally {
      await context.close();
    }
  },
  45_000,
);
