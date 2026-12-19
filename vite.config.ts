import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  const renderUrl = process.env.RENDER_EXTERNAL_URL;
  const renderOrigin = renderUrl ? new URL(renderUrl).origin : null;
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'render-social-preview',
        transformIndexHtml(html) {
          return renderOrigin
            ? html.replaceAll('https://unimous-two.vercel.app/social-preview.jpg', `${renderOrigin}/social-preview.jpg`)
            : html;
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeManifestIcons: false,
        manifest: {
          id: '/',
          name: 'Unimous - Anonymous Campus Spaces',
          short_name: 'Unimous',
          description:
            'Anonymous to the crowd. Accountable to Unimous. Playful anonymous rooms between departments, faculties, and universities.',
          theme_color: '#12110D',
          background_color: '#12110D',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          categories: ['education', 'social', 'communication'],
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
        workbox: {
          globIgnores: ['**/RoomView-*.js', '**/AdminView-*.{js,css}', '**/MyRoomsView-*.js', '**/pwa-*.png', '**/social-preview.jpg'],
          // Load the current HTML from the host. Cached HTML can reference assets from an older deployment.
          navigateFallback: null,
          globPatterns: ['**/*.{js,css,ico,png,svg,woff,woff2,jpg,jpeg}'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio preview environment
      hmr: false,
      watch: null,
    },
  };
});
