import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import {
  edge,
  mailbox,
  gmailConnections,
  serviceHarness,
} from './service-harness.mjs';
import { reportBrowserProvider } from './salesforce-browser-provider.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url)).replace(
  /\/$/,
  '',
);
const glyphRoot = `${root}/artifacts/glyph`;
const fixtures = fileURLToPath(
  new URL('../fixtures/', import.meta.url),
).replace(/\/$/, '');
const glyphRequire = createRequire(`${glyphRoot}/package.json`);
export async function reportBrowserHarness() {
  const previousAdmins = process.env.GLYPH_ADMIN_EMAILS;
  process.env.GLYPH_ADMIN_EMAILS = mailbox;
  const h = await serviceHarness();
  edge.getUser.mockResolvedValue({
    emailAddresses: [
      { emailAddress: mailbox, verification: { status: 'verified' } },
    ],
  });
  const state = { stale: false };
  edge.proxy.mockImplementation(reportBrowserProvider(state));
  edge.connections.mockResolvedValue(gmailConnections());
  const { createServer } = await import(glyphRequire.resolve('vite'));
  const cacheDir = await mkdtemp(join(tmpdir(), 'glyph-report-browser-'));
  const web = await createServer({
    configFile: false,
    root: glyphRoot,
    appType: 'custom',
    logLevel: 'silent',
    cacheDir,
    optimizeDeps: {
      entries: [`${fixtures}/salesforce-browser-entry.tsx`],
      include: [
        'react',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        '@tanstack/react-query',
        'wouter',
      ],
    },
    esbuild: { jsx: 'automatic' },
    resolve: {
      alias: {
        '@': `${glyphRoot}/src`,
        '@clerk/react': `${fixtures}/salesforce-browser-auth.ts`,
      },
      dedupe: ['react', 'react-dom', '@tanstack/react-query', 'wouter'],
    },
    server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [root] } },
  });
  web.middlewares.use(async (req, res, next) => {
    if (!req.url?.startsWith('/sequences/')) return next();
    const html = await web.transformIndexHtml(
      req.url,
      `<!doctype html><div id="root"></div><script type="module" src="/@fs/${fixtures}/salesforce-browser-entry.tsx"></script>`,
    );
    res.setHeader('content-type', 'text/html');
    res.end(
      html.replace('<script type="module" src="/@vite/client"></script>', ''),
    );
  });
  await web.listen();
  const webBase = `http://127.0.0.1:${web.httpServer.address().port}`;
  const executablePath =
    process.env.GLYPH_CHROMIUM_EXECUTABLE_PATH ??
    (existsSync('/repl/tools/bin/chromium')
      ? '/repl/tools/bin/chromium'
      : undefined);
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  return {
    h,
    state,
    async context() {
      const context = await browser.newContext();
      let closing = false;
      const close = context.close.bind(context);
      context.close = async (...args) => {
        closing = true;
        await close(...args);
      };
      await context.routeWebSocket('**/*', (socket) => socket.close());
      context.setDefaultTimeout(10_000);
      context.on('page', (page) => {
        page.on('pageerror', (error) =>
          console.error('Isolated browser error:', error.message),
        );
        page.on('console', (message) => {
          if (message.type() === 'error')
            console.error('Isolated browser console:', message.text());
        });
      });
      await context.route('**/*', async (route) => {
        try {
          const url = new URL(route.request().url());
          if (url.origin !== 'https://glyph.example') return route.abort();
          const base = url.pathname.startsWith('/api/') ? h.base : webBase;
          const response = await route.fetch({
            maxRedirects: 0,
            url: `${base}${url.pathname}${url.search}`,
            headers: {
              ...route.request().headers(),
              host: new URL(base).host,
              origin: 'https://glyph.example',
              'x-forwarded-host': 'glyph.example',
              'x-forwarded-proto': 'https',
              'x-test-user': 'system_admin',
              'x-test-session': 'isolated-browser-session',
            },
          });
          await route.fulfill({ response });
        } catch (error) {
          // Only teardown cancellation is ignorable; failures during the journey fail the suite.
          if (!closing) throw error;
        }
      });
      return context;
    },
    async close() {
      await browser.close();
      await web.close();
      await rm(cacheDir, { recursive: true, force: true });
      await h.close();
      if (previousAdmins === undefined) delete process.env.GLYPH_ADMIN_EMAILS;
      else process.env.GLYPH_ADMIN_EMAILS = previousAdmins;
    },
  };
}
