import type { CanvasKit, Image, Shader } from 'canvaskit-wasm'

import { hasImageFilters, imageFilterMatrix, type Fill } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { ResourceCache } from '#core/cache/resource'

export const IMAGE_CACHE_BYTES = 128 * 1024 * 1024
const MAX_CACHED_IMAGES = 256
const BYTES_PER_PIXEL = 4
/** An image's mipmaps add a third to it. */
const WITH_MIPMAPS = 4 / 3

type CachedImage = Pick<Image, 'width' | 'height' | 'delete'>

/** Decoded images by content hash. Recorded pictures may hold references past their eviction. */
export function createImageCache<T extends CachedImage = Image>(maxWeight = IMAGE_CACHE_BYTES) {
  return new ResourceCache<string, T>({
    maxEntries: MAX_CACHED_IMAGES,
    maxWeight,
    weight: (image) => Math.ceil(image.width() * image.height() * BYTES_PER_PIXEL * WITH_MIPMAPS),
    dispose: (image) => image.delete()
  })
}

/** Where an image paint puts its image on a layer of `layer`'s size, from image pixels. */
export function imagePlacement(
  ck: CanvasKit,
  fill: Pick<Fill, 'imageScaleMode' | 'imageTransform' | 'scale'>,
  layer: Size,
  image: Size
): number[] {
  const { Matrix } = ck
  const mode = fill.imageScaleMode ?? 'FILL'
  if (mode === 'TILE') {
    // As in Figma, a tile is the image at its own size times the paint's scale.
    const scale = fill.scale && fill.scale > 0 ? fill.scale : 1
    return Matrix.scaled(scale, scale)
  }
  if (mode === 'CROP' && fill.imageTransform) {
    const { m00, m01, m02, m10, m11, m12 } = fill.imageTransform
    const crop = Matrix.invert([m00, m01, m02, m10, m11, m12, 0, 0, 1])
    const toUnit = Matrix.scaled(1 / image.width, 1 / image.height)
    if (crop) return Matrix.multiply(Matrix.scaled(layer.width, layer.height), crop, toUnit)
  }
  const ratios = [layer.width / image.width, layer.height / image.height]
  const scale = mode === 'FIT' ? Math.min(...ratios) : Math.max(...ratios)
  const x = (layer.width - image.width * scale) / 2
  const y = (layer.height - image.height * scale) / 2
  return [scale, 0, x, 0, scale, y, 0, 0, 1]
}

/** Decodes the images fills name, once each, with their adjustments baked in. */
export class FillImages {
  private readonly cache = createImageCache()

  constructor(private readonly ck: CanvasKit) {}

  /** The shader an image paint draws through, or null when its image is missing or broken. */
  shader(fill: Fill, layer: Size, images: ReadonlyMap<string, Uint8Array>): Shader | null {
    const hash = fill.imageHash
    if (!hash) return null
    const adjust = hasImageFilters(fill.filters) ? imageFilterMatrix(fill.filters) : null
    const key = adjust ? `${hash}|${adjust.join(',')}` : hash
    const known = this.cache.get(key)
    if (known) return this.imageShader(known, fill, layer)
    const bytes = images.get(hash)
    const image = bytes ? this.decode(bytes, adjust) : null
    if (!image) return null
    const kept = this.cache.set(key, image)
    try {
      return this.imageShader(image, fill, layer)
    } finally {
      // An image too big for the cache is still ours.
      if (!kept) image.delete()
    }
  }

  clear(): void {
    this.cache.clear()
  }

  private imageShader(image: Image, fill: Fill, layer: Size): Shader | null {
    const { TileMode, FilterMode, MipmapMode } = this.ck
    const size = { width: image.width(), height: image.height() }
    const placement = imagePlacement(this.ck, fill, layer, size)
    if (fill.imageScaleMode === 'TILE') {
      const repeat = TileMode.Repeat
      return image.makeShaderCubic(repeat, repeat, 1 / 3, 1 / 3, placement)
    }
    const outside = fill.imageScaleMode === 'FIT' ? TileMode.Decal : TileMode.Clamp
    return image.makeShaderOptions(
      outside,
      outside,
      FilterMode.Linear,
      MipmapMode.Linear,
      placement
    )
  }

  private decode(bytes: Uint8Array, adjust: number[] | null): Image | null {
    const image = this.ck.MakeImageFromEncoded(bytes)
    if (!image) return null
    const adjusted = adjust ? this.adjusted(image, adjust) : null
    try {
      return (adjusted ?? image).makeCopyWithDefaultMipmaps()
    } finally {
      adjusted?.delete()
      image.delete()
    }
  }

  /** The canvas's SVG filter applies the same color matrix, so exports match it. */
  private adjusted(image: Image, matrix: number[]): Image | null {
    const surface = this.ck.MakeSurface(image.width(), image.height())
    if (!surface) return null
    const paint = new this.ck.Paint()
    const filter = this.ck.ColorFilter.MakeMatrix(matrix)
    paint.setColorFilter(filter)
    const canvas = surface.getCanvas()
    canvas.clear(this.ck.TRANSPARENT)
    canvas.drawImage(image, 0, 0, paint)
    const adjusted = surface.makeImageSnapshot()
    for (const made of [filter, paint]) made.delete()
    // Frees the surface's pixels too, which `delete` leaves allocated.
    surface.dispose()
    return adjusted
  }
}
