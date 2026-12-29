import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';
import esbuildPluginPino from 'esbuild-plugin-pino';
import { readFile, rm, writeFile } from 'node:fs/promises';
import {
  apiExternalPackages,
  assertApiSourceMapPolicy,
  apiModuleReplacements,
} from './build-policy.mjs';

// Plugins (e.g. 'esbuild-plugin-pino') may use `require` to resolve dependencies
globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

const omitUnreachableModules = {
  name: 'omit-unreachable-modules',
  setup(build) {
    for (const { filter, contents } of apiModuleReplacements)
      build.onLoad({ filter }, (args) => ({
        contents,
        resolveDir: path.dirname(args.path),
      }));
  },
};

async function buildAll() {
  const distDir = path.resolve(artifactDir, 'dist');
  await rm(distDir, { recursive: true, force: true });

  await esbuild({
    entryPoints: [path.resolve(artifactDir, 'src/index.ts')],
    platform: 'node',
    bundle: true,
    format: 'esm',
    outdir: distDir,
    outExtension: { '.js': '.mjs' },
    logLevel: 'info',
    // Keep only runtime boundaries used by this service: native addons,
    // PostgreSQL's optional native driver and Cloud Storage's own package tree.
    external: apiExternalPackages,
    // Smaller output to parse at startup. Names are kept for readable errors.
    minify: true,
    keepNames: true,
    // Keep mapped production stacks without packaging original source text.
    sourcemap: 'linked',
    sourcesContent: process.env.NODE_ENV !== 'production',
    plugins: [
      omitUnreachableModules,
      // pino relies on workers to handle logging, instead of externalizing it we use a plugin to handle it
      esbuildPluginPino({ transports: ['pino-pretty'] }),
    ],
    // Make sure packages that are cjs only (e.g. express) but are bundled continue to work in our esm output file
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
    `,
    },
  });
  const sourceMap = JSON.parse(
    await readFile(path.resolve(distDir, 'index.mjs.map'), 'utf8'),
  );
  assertApiSourceMapPolicy(sourceMap, process.env.NODE_ENV);
  await bundleNetworkDatabase(distDir);
}

// Public-domain (PDDL) IP-to-network table from iptoasn.com. It is read locally
// at runtime; without it opens are still recorded, with an unknown network.
async function bundleNetworkDatabase(distDir) {
  try {
    const response = await fetch(
      'https://iptoasn.com/data/ip2asn-combined.tsv.gz',
      { signal: AbortSignal.timeout(60_000) },
    );
    if (!response.ok) throw new Error(`status ${response.status}`);
    await writeFile(
      path.join(distDir, 'ip2asn.tsv.gz'),
      Buffer.from(await response.arrayBuffer()),
    );
  } catch {
    console.warn(
      'IP network database unavailable; networks will show as unknown.',
    );
  }
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
