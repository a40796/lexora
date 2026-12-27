import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { APP_NAME, TAGLINE } from '../brand.ts';

export default defineConfig({
  plugins: [
    react(),
    { name: 'app-name', transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', APP_NAME).replaceAll('%TAGLINE%', TAGLINE['zh-Hant']) },
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: APP_NAME, short_name: APP_NAME, description: TAGLINE['zh-Hant'], lang: 'zh-Hant', start_url: '/', display: 'standalone',
        background_color: '#FAFCFE', theme_color: '#FAFCFE',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/^\/api\//],
        // 離線時仍可看筆記、範本與進度；設定與寫入一律走網路
        runtimeCaching: [{
          urlPattern: ({ url, request }) => request.method === 'GET' && /^\/api\/(notes(\/\d+)?|templates|review|stats|tags)$/.test(url.pathname),
          handler: 'NetworkFirst',
          options: { cacheName: 'api', networkTimeoutSeconds: 5, expiration: { maxEntries: 200, maxAgeSeconds: 30 * 86400 }, cacheableResponse: { statuses: [200] } },
        }],
      },
    }),
  ],
  server: { port: 5180, strictPort: true, proxy: { '/api': 'http://127.0.0.1:4100' } },
});
