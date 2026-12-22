import { expectDefined } from '#core-tests/helpers/assert'
import type { CanvasKit, Surface } from 'canvaskit-wasm'

/** What is drawn on a surface: four bytes a pixel, red first, rows from the top, sRGB. */
export function pixelsOfSurface(ck: CanvasKit, surface: Surface): Uint8Array {
  const [width, height] = [surface.width(), surface.height()]
  const { ColorType, AlphaType, ColorSpace } = ck
  const format = {
    colorSpace: ColorSpace.SRGB,
    alphaType: AlphaType.Unpremul,
    colorType: ColorType.RGBA_8888
  }
  surface.flush()
  const read = surface.getCanvas().readPixels(0, 0, { width, height, ...format })
  return Uint8Array.from(expectDefined(read, 'pixels'))
}
