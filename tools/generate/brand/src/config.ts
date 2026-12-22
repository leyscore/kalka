export const BRAND = {
  /** The Kalka blue of the tile. */
  blue: '#2F5BEA',
  /** The K on the tile, and on dark surfaces. */
  paper: '#EFEFEC',
  /** The K in a single color on light surfaces. */
  ink: '#121214',
  /** The radius of the corners of the tile, as a part of its side: 22% in the brand kit. */
  tileRadius: 225 / 1024,
  /** The part of the tile that the K spans, and less of it where the platform may crop. */
  markScale: 0.72,
  maskableScale: 0.54
}

/** An icon: `svg`, `ico`, or the side of a square PNG in pixels. */
type Format = number | 'ico' | 'svg'

const SITE_ICONS: Record<string, Format> = {
  'favicon.ico': 'ico',
  'apple-touch-icon.png': 180,
  'brand/favicon.svg': 'svg',
  'brand/favicon-96x96.png': 96,
  'brand/app-icon.svg': 'svg',
  'brand/app-icon-1024.png': 1024,
  'brand/mark.svg': 'svg',
  'brand/mark-dark.svg': 'svg',
  'brand/mark-mono.svg': 'svg',
  'brand/mark-mono-dark.svg': 'svg',
  'brand/mark-micro.svg': 'svg',
  'brand/mark-micro-dark.svg': 'svg'
}

/** Icons of the app when it is installed from a browser, which the documentation is not. */
const INSTALLED_ICONS: Record<string, Format> = {
  'brand/pwa-192.png': 192,
  'brand/pwa-512.png': 512,
  'brand/pwa-maskable-512.png': 512
}

/** Where icons go, and which. */
export const TARGETS = {
  web: { folder: 'public', icons: { ...SITE_ICONS, ...INSTALLED_ICONS } },
  docs: { folder: 'packages/docs/public', icons: SITE_ICONS }
}
export type BrandTarget = keyof typeof TARGETS
export const TARGET_NAMES = ['web', 'docs'] as const satisfies readonly BrandTarget[]
