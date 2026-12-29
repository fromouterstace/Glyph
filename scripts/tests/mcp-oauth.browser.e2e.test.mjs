import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { chromium } from 'playwright';
import {
  appRequest,
  exchangeCode,
  h,
  ownerOne,
  resource,
  setupMcpTestContext,
  teardownMcpTestContext,
} from './helpers/mcp-test-context.mjs';

let browser;

beforeAll(async () => {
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
}, 60_000);

afterAll(async () => {
  if (browser) await browser.close();
  await teardownMcpTestContext();
}, 30_000);

test('browser completes MCP consent, loopback callback, exchange and revocation', async () => {
  let callbackResult = null;
  const callbackServer = createServer((request, response) => {
    const returned = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (returned.pathname !== '/callback') {
      response.writeHead(404);
      response.end();
      return;
    }
    callbackResult = {
      code: returned.searchParams.get('code'),
      state: returned.searchParams.get('state'),
    };
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(
      '<!doctype html><title>OAuth callback received</title><p>Authorization received.</p>',
    );
  });
  callbackServer.listen(0, '127.0.0.1');
  await once(callbackServer, 'listening');
  try {
    const callback = `http://127.0.0.1:${callbackServer.address().port}/callback`;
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
      await page.goto(authorization.href, { waitUntil: 'domcontentloaded' });
      const signInUrl = new URL(page.url());
      expect(signInUrl.pathname).toBe('/sign-in');
      const returnPath = signInUrl.searchParams.get('redirect_url') ?? '';
      expect(returnPath.startsWith('/authorize?')).toBe(true);
      expect(
        new URL(returnPath, h.base).origin === new URL(h.base).origin,
      ).toBe(true);
      await context.setExtraHTTPHeaders({
        'x-test-user': ownerOne,
        'x-test-session': `${ownerOne}-browser-session`,
      });
      await page.goto(new URL(returnPath, h.base).href, {
        waitUntil: 'domcontentloaded',
      });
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
      expect(callbackResult?.state === state).toBe(true);
      expect(Boolean(callbackResult?.code)).toBe(true);

      const tokenResponse = await exchangeCode(
        callbackResult.code,
        verifier,
        callback,
        clientId,
      );
      expect(tokenResponse.status).toBe(200);
      const tokens = await tokenResponse.json();
      expect(tokens.scope.split(' ')).toContain('glyph:read');
      const revocation = await appRequest('/revoke', {
        method: 'POST',
        body: new URLSearchParams({
          client_id: clientId,
          token: tokens.access_token,
          token_type_hint: 'access_token',
        }),
      });
      expect(revocation.status).toBe(200);
      const revokedRequest = await appRequest('/api/mcp', {
        method: 'POST',
        body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
        headers: {
          authorization: `Bearer ${tokens.access_token}`,
          accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': '2025-06-18',
        },
      });
      expect(revokedRequest.status).toBe(401);
    } finally {
      await context.close();
    }
  } finally {
    callbackServer.closeAllConnections();
    await new Promise((resolve) => callbackServer.close(resolve));
  }
}, 45_000);
