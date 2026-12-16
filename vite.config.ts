import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const cloud = Boolean(env.VITE_SUPABASE_URL && (env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY));
  // GitHub Pages serves a project site under /<repo>/; the Android app and other hosts serve from the root.
  const native = process.env.SILLAGE_TARGET === 'android';
  const repo = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? 'Sillage';
  const base = !native && process.env.GITHUB_PAGES === 'true' ? `/${repo}/` : '/';
  return {
    base,
    define: {
      'import.meta.env.VITE_APP_VERSION': JSON.stringify(process.env.npm_package_version ?? ''),
      'import.meta.env.VITE_NATIVE': JSON.stringify(native),
    },
    plugins: [
      react(),
      VitePWA({
        // The Android app ships its files inside the APK; a service worker would only add a stale cache.
        disable: native,
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: 'Sillage',
          short_name: 'Sillage',
          description: 'Your fragrance collection, wear journal and daily rotation.',
          theme_color: '#6b1d35',
          background_color: '#faf7f5',
          display: 'standalone',
          start_url: base,
          scope: base,
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          // A local-only build never loads the Supabase client, so don't cache it.
          globIgnores: cloud ? [] : ['**/supabase-*.js'],
          // must be the precached URL under the base, or the worker fails to install on a subpath
          navigateFallback: `${base}index.html`,
          cleanupOutdatedCaches: true,
          // The smart background remover (runtime ~15 MB, model 4.6 MB) and the WebP encoder are
          // too big to precache for everyone: they download the first time a photo needs them,
          // then stay cached, so they work offline from then on.
          runtimeCaching: [
            {
              urlPattern: /\/(?:models\/[^/]+\.onnx|assets\/[^/]+\.wasm)$/,
              handler: 'CacheFirst',
              options: { cacheName: 'sillage-engines', expiration: { maxEntries: 12 } },
            },
          ],
        },
        devOptions: { enabled: false },
      }),
    ],
    build: {
      target: 'es2022',
      // source maps help debug the website; they'd only bloat the APK
      sourcemap: !native,
      rolldownOptions: {
        output: {
          // Libraries change rarely; separate chunks stay cached across app updates.
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
              { name: 'router', test: /node_modules[\\/](react-router|react-router-dom)[\\/]/ },
              { name: 'data', test: /node_modules[\\/](dexie|dexie-react-hooks|zod)[\\/]/ },
            ],
          },
        },
      },
    },
    server: { port: 5173, strictPort: true },
    // both load their WebAssembly next to their own files; pre-bundling would break those paths
    optimizeDeps: { exclude: ['onnxruntime-web', '@jsquash/webp'] },
  };
});
