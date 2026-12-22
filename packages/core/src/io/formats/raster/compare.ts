import pixelmatch from 'pixelmatch'

import type { Size } from '@kalka/scene-graph/primitives'

import type { RasterCodec } from './pixels'

export interface PixelComparison extends Size {
  changedPixels: number
  /** Changed pixels in the highlight color over transparency, as a PNG; null when none. */
  mask: Uint8Array | null
}

const DEFAULTS: {
  /** How far a pixel's color can move and count as the same, from 0 to 1. */
  threshold: number
  highlight: [number, number, number]
} = { threshold: 0.1, highlight: [255, 51, 102] }

export type PixelComparisonOptions = Partial<typeof DEFAULTS>

/** Counts and marks the pixels two images of one size differ in, antialiased edges aside. */
export function comparePNGs(
  codec: RasterCodec,
  before: Uint8Array,
  after: Uint8Array,
  options: PixelComparisonOptions = {}
): PixelComparison | null {
  const [old, current] = [before, after].map((file) => codec.decode(file))
  if (!old || !current) return null
  const { width, height } = old
  if (current.width !== width || current.height !== height) return null

  const { threshold, highlight } = { ...DEFAULTS, ...options }
  const data = new Uint8Array(width * height * 4)
  const marking = { threshold, diffColor: highlight, diffMask: true }
  const changedPixels = pixelmatch(old.data, current.data, data, width, height, marking)
  const mask = changedPixels > 0 ? codec.encodePNG({ width, height, data }) : null
  return { width, height, changedPixels, mask }
}
