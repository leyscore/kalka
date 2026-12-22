import { VitePWA, type VitePWAOptions } from 'vite-plugin-pwa'

const BACKDROP = '#1e1e1e'

const pwaIcon = (file: string, size: number, purpose: 'any' | 'maskable') => ({
  src: `/brand/${file}.png`,
  type: 'image/png',
  sizes: `${size}x${size}`,
  purpose
})

/** What an installed Kalka is called and looks like while it starts. */
const manifest: VitePWAOptions['manifest'] = {
  name: 'Kalka',
  short_name: 'Kalka',
  description: 'Open-source design editor',
  categories: ['design', 'productivity'],
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'any',
  background_color: BACKDROP,
  theme_color: BACKDROP,
  icons: [
    pwaIcon('pwa-192', 192, 'any'),
    pwaIcon('pwa-512', 512, 'any'),
    pwaIcon('pwa-maskable-512', 512, 'maskable')
  ]
}

export function kalkaPwaPlugin() {
  return VitePWA({
    // A new version takes over by itself. In development there is no worker to get in the way.
    registerType: 'autoUpdate',
    devOptions: { enabled: false },
    workbox: {
      // CanvasKit and the engine are several megabytes each.
      maximumFileSizeToCacheInBytes: 12 * 2 ** 20,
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
    manifest
  })
}
