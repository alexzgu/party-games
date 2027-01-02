/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { APP } from './src/app.config.ts';
import { NEWS } from './src/lib/newsLatest.ts';

/** Shell routes/components kept in the core precache alongside the entry chunk. */
const CORE_SHELL_SUFFIXES = [
  '/src/pages/News.svelte',
  '/src/components/fizz/Fizz.svelte',
  '/src/components/UpdatePopup.svelte',
];

/**
 * Computes the exact transitive static dependency closure (JS, CSS, assets) of the app entry
 * and core shell chunks during the client build so `manifestTransforms` can split precache
 * into a small core tier and an on-demand `offline-manifest.json`.
 */
function coreShellTracker(coreFiles: Set<string>): Plugin {
  return {
    name: 'core-shell-tracker',
    apply: 'build',
    generateBundle(_options, bundle) {
      if (this.environment.name !== 'client') return;
      coreFiles.clear();
      type BundleChunk = {
        type: 'chunk';
        fileName: string;
        isEntry: boolean;
        facadeModuleId: string | null;
        imports: string[];
        viteMetadata?: { importedCss?: Set<string>; importedAssets?: Set<string> };
      };
      const chunks = new Map<string, BundleChunk>();
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk') chunks.set(item.fileName, item as BundleChunk);
      }
      const queue: string[] = [];
      for (const chunk of chunks.values()) {
        const facade = chunk.facadeModuleId?.replace(/\\/g, '/') ?? '';
        if (
          chunk.isEntry ||
          chunk.fileName.includes('workbox-window') ||
          CORE_SHELL_SUFFIXES.some((suffix) => facade.endsWith(suffix))
        ) {
          queue.push(chunk.fileName);
        }
      }
      const visited = new Set<string>();
      while (queue.length) {
        const fileName = queue.shift()!;
        if (visited.has(fileName)) continue;
        visited.add(fileName);
        coreFiles.add(fileName);
        const chunk = chunks.get(fileName);
        if (!chunk) continue;
        for (const css of chunk.viteMetadata?.importedCss ?? []) coreFiles.add(css);
        for (const asset of chunk.viteMetadata?.importedAssets ?? []) coreFiles.add(asset);
        for (const imp of chunk.imports) {
          if (!visited.has(imp)) queue.push(imp);
        }
      }
    },
  };
}

const coreFiles = new Set<string>();

function builtinIndex(): Plugin {
  const id = 'virtual:builtin-index';
  const resolvedId = '\0' + id;
  const content = fileURLToPath(new URL('./src/content', import.meta.url));
  return {
    name: 'builtin-index',
    resolveId(source) {
      if (source === id) return resolvedId;
    },
    async load(source) {
      if (source !== resolvedId) return;
      const index: Record<string, (readonly [string, string])[]> = {};
      this.addWatchFile(content);
      for (const folder of await readdir(content, { withFileTypes: true })) {
        if (!folder.isDirectory()) continue;
        const dir = join(content, folder.name);
        this.addWatchFile(dir);
        const entries: (readonly [string, string])[] = [];
        index[folder.name] = entries;
        for (const name of (await readdir(dir)).sort()) {
          if (!name.endsWith('.json')) continue;
          const file = join(dir, name);
          this.addWatchFile(file);
          const d = JSON.parse(await readFile(file, 'utf8'));
          for (const pack of d.packs ?? [d]) entries.push([pack.id, pack.name]);
        }
      }
      return `export default ${JSON.stringify(index)};`;
    },
  };
}

/** Puts the version in the page and in version.json (src/lib/version.ts). */
function version(): Plugin {
  const content = JSON.stringify({ n: Number(process.env.GITHUB_RUN_NUMBER) || 0, at: new Date().toISOString(), news: NEWS.id, teaser: NEWS.teaser });
  return {
    name: 'version',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'version', content }, injectTo: 'head' }],
    generateBundle() { if (this.environment.name === 'client') this.emitFile({ type: 'asset', fileName: 'version.json', source: content }); },
  };
}

// base './' keeps the build portable: GitHub Pages subpath, a laptop, anywhere.
export default defineConfig({
  base: './',
  plugins: [
    builtinIndex(),
    svelte(),
    version(),
    coreShellTracker(coreFiles),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      integration: {
        configureCustomSWViteBuild(config) {
          const output = config.build?.rollupOptions?.output;
          if (!output || Array.isArray(output) || !output.inlineDynamicImports) return;
          // Keep the service worker in one file using Vite 8's replacement setting.
          delete output.inlineDynamicImports;
          output.codeSplitting = false;
        },
      },
      includeManifestIcons: false,
      manifest: {
        name: APP.name,
        short_name: APP.shortName,
        description: APP.name,
        theme_color: '#120d24',
        background_color: '#120d24',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,json,webmanifest,mp3}'],
        manifestTransforms: [async (manifest) => {
          if (!coreFiles.size) throw new Error('coreShellTracker did not record any client shell chunks');
          // Drop any stale offline-manifest.json from a previous build before partitioning.
          const entries = await Promise.all(
            manifest
              .filter((entry) => entry.url !== 'offline-manifest.json')
              .map(async (entry) => {
                const file = fileURLToPath(new URL(`./dist/${entry.url}`, import.meta.url));
                const data = await readFile(file);
                const digest = createHash('sha256').update(data).digest('base64');
                return { ...entry, size: data.length, integrity: `sha256-${digest}` };
              }),
          );
          const isCore = (url: string) =>
            !url.startsWith('assets/') || url.endsWith('.woff2') || coreFiles.has(url);
          const core = entries.filter((entry) => isCore(entry.url));
          const onDemand = entries
            .filter((entry) => !isCore(entry.url))
            .sort((a, b) => a.url.localeCompare(b.url))
            .map(({ url, integrity, size }) => ({ url, integrity, size }));
          if (!core.some((entry) => /^assets\/News-.*\.js$/.test(entry.url))) {
            throw new Error('Expected News-*.js chunk in core precache manifest');
          }
          const offlineBody = JSON.stringify(onDemand);
          const offlineBuf = Buffer.from(offlineBody, 'utf8');
          const offlinePath = fileURLToPath(new URL('./dist/offline-manifest.json', import.meta.url));
          await writeFile(offlinePath, offlineBuf);
          const offlineHash = createHash('sha256').update(offlineBuf);
          const offlineIntegrity = `sha256-${offlineHash.copy().digest('base64')}`;
          const offlineRevision = offlineHash.digest('hex').slice(0, 32);
          core.push({
            url: 'offline-manifest.json',
            revision: offlineRevision,
            size: offlineBuf.length,
            integrity: offlineIntegrity,
          });
          return { manifest: core };
        }],
      },
    }),
  ],
  build: { target: 'es2022', cssMinify: true },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'worker/src/**/*.test.ts'] },
});
