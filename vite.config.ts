import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function resolveBuildVersion(command: 'serve' | 'build'): string {
  const explicit = String(process.env.APP_BUILD_ID || '').trim();
  if (explicit) {
    return explicit.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
  }
  if (command === 'serve') {
    return 'dev';
  }
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const rand = crypto.randomBytes(3).toString('hex');
  return `faheem-${stamp}-${rand}`;
}

export default defineConfig(({command}) => {
  const appVersion = resolveBuildVersion(command);
  const builtAt = new Date().toISOString();

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_BUILT_AT__: JSON.stringify(builtAt),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: [
          'assets/aistudio/file_0000000053b882088a0d401a53839f57_a06ee953.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'favicon-64x64.png',
          'favicon-32x32.png',
          'offline.html',
        ],
        manifest: {
          id: '/',
          name: 'FAHEEM AI — فهيم',
          short_name: 'فهيم',
          description:
            'منصة تعلم ذكية مرنة تُدار بالمحتوى والوكلاء الذكيين — تعلّم بطريقتك، وتقدّم بثقة.',
          lang: 'ar',
          dir: 'rtl',
          theme_color: '#0F766E',
          background_color: '#FFFFFF',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        injectManifest: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: [
            'assets/*.{js,css,woff,woff2}',
            'offline.html',
            'pwa-*.png',
            'apple-touch-icon.png',
            'favicon-*.png',
          ],
          globIgnores: [
            '**/index.html',
            '**/version.json',
            '**/manifest.webmanifest',
            '**/sw.js',
          ],
        },
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
          type: 'module',
        },
      }),
      {
        name: 'faheem-version-manifest',
        transformIndexHtml(html) {
          return html.replace(
            '</head>',
            `    <meta name="faheem-app-version" content="${appVersion}" />\n  </head>`
          );
        },
        closeBundle(error?: Error): void {
          if (error || command !== 'build') {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(
              path.resolve(distDir, 'version.json'),
              JSON.stringify({version: appVersion, builtAt}, null, 2),
              'utf8'
            );
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three')) {
              return 'three-vendor';
            }
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
