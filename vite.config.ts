import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'

export default defineConfig(({ mode }) => {
  // Cache menu requests from whichever API this build talks to. Workbox copies
  // urlPattern into sw.js as source, so it must be a RegExp, not a closure.
  const apiOrigin = new URL(loadEnv(mode, '.', 'VITE_').VITE_API_URL || 'https://api.nomnomtails.in').origin
  const menuPattern = new RegExp(`^${apiOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/api/(products|meal-plans)(\\?.*)?$`)
  const demo = loadEnv(mode, '.', 'VITE_').VITE_DEMO === 'true'
  return {
  plugins: [
    react(),
    // Vite emits the demo photos even when the demo module is dropped; keep them out of real builds.
    {
      name: 'drop-demo-photos',
      apply: 'build',
      generateBundle(_, bundle) {
        if (demo) return
        for (const file of Object.keys(bundle)) {
          if (/^assets\/(products|meal-plans)-.*\.avif$/.test(file)) delete bundle[file]
        }
      },
    },
    // index.php and sitemap.php (page tags for crawlers) ask this build's API for the tags.
    {
      name: 'seo-php-api-origin',
      apply: 'build',
      writeBundle(options) {
        const out = options.dir ?? 'dist'
        for (const f of ['index.php', 'sitemap.php']) {
          const file = path.join(out, f)
          if (existsSync(file)) writeFileSync(file, readFileSync(file, 'utf8').replaceAll('__API_ORIGIN__', apiOrigin))
        }
      },
    },
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script',
      includeAssets: ['apple-touch-icon.png', 'favicon-48.png', 'brand/*.svg'],
      manifest: {
        id: '/',
        name: 'Nom Nom Tails',
        short_name: 'NomNomTails',
        description: 'Fresh food for community dogs in North Bengaluru. Full bowls. Wagging tails.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#fff6ee',
        theme_color: '#fff6ee',
        lang: 'en',
        categories: ['food', 'shopping', 'lifestyle'],
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Meal plans', short_name: 'Meal plans', url: '/premium', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'Cart', short_name: 'Cart', url: '/cart', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'Kindness meter', short_name: 'Kindness', url: '/kindness', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        // Take over as soon as a new version is installed, so phones never stay on an old build
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        navigateFallback: '/index.html',
        // Opens the right page when a phone notification (order update) is tapped.
        importScripts: ['/sw-notifications.js'],
        runtimeCaching: [
          {
            // Product and meal-plan photos
            urlPattern: ({ url }) => url.pathname.startsWith('/storage/') || /\.(avif|webp|png|jpe?g)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              // New name (was 'images'): phones had kept broken copies of dish photos there.
              cacheName: 'photos',
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30 },
              // Keep only real photos: never an error page or the app's HTML in place of a photo.
              plugins: [
                {
                  cacheWillUpdate: async ({ response }) =>
                    response && (response.type === 'opaque' || (response.ok && (response.headers.get('content-type') || '').startsWith('image/'))) ? response : null,
                },
              ],
            },
          },
          {
            // Public menu data: always try for the latest dishes and prices, fall back to the
            // last copy when offline or slow (a stale copy showed old prices and hid new dishes).
            urlPattern: menuPattern,
            handler: 'NetworkFirst',
            options: { cacheName: 'menu', networkTimeoutSeconds: 4 },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
            handler: 'CacheFirst',
            options: { cacheName: 'fonts', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
        ],
      },
    }),
  ],
}
})
