/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { APP } from './src/app.config.ts';
import { NEWS } from './src/lib/newsLatest.ts';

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
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,json,webmanifest}'],
        manifestTransforms: [async (manifest) => ({
          manifest: await Promise.all(manifest.map(async (entry) => {
            const file = fileURLToPath(new URL(`./dist/${entry.url}`, import.meta.url));
            const digest = createHash('sha256').update(await readFile(file)).digest('base64');
            return { ...entry, integrity: `sha256-${digest}` };
          })),
        })],
      },
    }),
  ],
  build: { target: 'es2022', cssMinify: true },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'worker/src/**/*.test.ts'] },
});
