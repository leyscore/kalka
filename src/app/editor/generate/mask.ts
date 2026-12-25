import type { DrawingSources } from './models'

const EXPLAINED =
  'The last image is a mask of the first one, not something to draw: change the first image only where the mask is white, and keep everything else exactly as it is, at the same place and size.'

/** For a model that is given no mask apart: it comes as one more image, and words say what it is. */
export function withMaskShown(
  prompt: string,
  { images, mask }: DrawingSources
): { prompt: string; images: readonly string[] } {
  if (!mask) return { prompt, images }
  return { prompt: `${prompt}\n\n${EXPLAINED}`, images: [...images, mask] }
}
