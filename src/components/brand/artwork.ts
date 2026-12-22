/** Kalka's drawings in `public/brand`, on a light ground and on a dark one. */
const ARTWORK = {
  /** The K. */
  mark: { light: 'mark', dark: 'mark-dark' },
  /** The K redrawn to stay sharp at the size of an icon. */
  micro: { light: 'mark-micro', dark: 'mark-micro-dark' },
  mono: { light: 'mark-mono', dark: 'mark-mono-dark' },
  /** The blue tile brings its own ground, so it is the same on both. */
  'app-icon': { light: 'app-icon', dark: 'app-icon' }
} as const

export type BrandArtwork = keyof typeof ARTWORK
export type BrandGround = 'light' | 'dark'

export function brandArtworkURL(artwork: BrandArtwork, ground: BrandGround): string {
  return `/brand/${ARTWORK[artwork][ground]}.svg`
}
