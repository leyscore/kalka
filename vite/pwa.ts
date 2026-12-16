import { VitePWA } from 'vite-plugin-pwa'

export function kalkaPwaPlugin() {
  return VitePWA({
    registerType: 'autoUpdate',
    devOptions: { enabled: false },
    workbox: {
      maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
      globPatterns: ['**/*.{js,css,html,wasm,png,svg,ico,ttf,webmanifest}'],
      // The speech model's runtime (~28 MB each) loads only when someone dictates without
      // a provider, so the browser caches it on that first use instead of every install.
      globIgnores: ['**/ort-wasm-*'],
      navigateFallback: '/index.html',
      // OAuth callbacks are standalone pages that relay a redirect, not app routes. Kalka
      // Cloud serves the editor at its root next to its own pages and API, which the cached
      // editor must not answer for.
      navigateFallbackDenylist: [
        /^\/oauth\//,
        /^\/(?:console|api|w|auth|billing|stripe|healthz)(?:\/|$)/
      ]
    },
    manifest: {
      name: 'Kalka',
      short_name: 'Kalka',
      description: 'Open-source design editor',
      display: 'standalone',
      orientation: 'any',
      start_url: '/',
      scope: '/',
      theme_color: '#1e1e1e',
      background_color: '#1e1e1e',
      categories: ['design', 'productivity'],
      icons: [
        { src: '/brand/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/brand/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        {
          src: '/brand/pwa-maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable'
        }
      ]
    }
  })
}
