import type { CanvasKit, EncodedImageFormat, Image, Surface } from 'canvaskit-wasm'

import type { Color } from '@kalka/scene-graph'
import type { VisualBounds } from '@kalka/scene-graph/geometry'
import type { Rect, Size } from '@kalka/scene-graph/primitives'

import type { SkiaRenderer } from '#core/canvas'
import type { PageRef } from '#core/document-refs'

import { pixelInfo, withSurface } from './surface'
import { trimmedArea } from './trim'

export type RasterExportFormat = 'PNG' | 'JPG' | 'WEBP'
export type ExportFormat = RasterExportFormat | 'SVG'

/** A part of a page, to draw at `scale`. */
export interface ScaledArea {
  bounds: VisualBounds
  scale: number
}

/** What an image shows of a page, and how large. */
export type ImageFrame = ScaledArea & Size

export interface PageDrawing extends PageRef {
  frame: ImageFrame
  /** Drawn behind the page; transparent without one. */
  background?: Color
}

export interface ImageEncoding {
  format: ExportFormat
  quality: number
  /** Cut transparent edges off, as an export of layers without a background does. */
  trimTransparent?: boolean
}

/** Pages are drawn at twice the size and scaled down, which smooths edges further. */
const SUPERSAMPLING = 2

function drawPage(
  renderer: SkiaRenderer,
  surface: Surface,
  { graph, pageId, frame, background }: PageDrawing
): void {
  const canvas = surface.getCanvas()
  const { bounds, scale } = frame
  const { r, g, b } = background ?? { r: 0, g: 0, b: 0 }
  const { ck } = renderer
  canvas.clear(background ? ck.Color4f(r, g, b, 1) : ck.TRANSPARENT)
  canvas.scale(SUPERSAMPLING, SUPERSAMPLING)
  canvas.scale(scale, scale)
  canvas.translate(-bounds.minX, -bounds.minY)
  renderer.renderSceneToCanvas(canvas, graph, pageId)
  surface.flush()
}

function scaleDown(ck: CanvasKit, image: Image, surface: Surface, { width, height }: Size): void {
  const canvas = surface.getCanvas()
  canvas.clear(ck.TRANSPARENT)
  const from = ck.LTRBRect(0, 0, image.width(), image.height())
  const onto = ck.LTRBRect(0, 0, width, height)
  canvas.drawImageRectOptions(image, from, onto, ck.FilterMode.Linear, ck.MipmapMode.None, null)
  surface.flush()
}

function encodedFormat(ck: CanvasKit, format: ExportFormat): EncodedImageFormat {
  if (format === 'JPG') return ck.ImageFormat.JPEG
  return format === 'WEBP' ? ck.ImageFormat.WEBP : ck.ImageFormat.PNG
}

function encodeArea(
  renderer: SkiaRenderer,
  surface: Surface,
  { x, y, width, height }: Rect,
  { format, quality }: ImageEncoding
): Uint8Array | null {
  const { ck } = renderer
  const image = surface.makeImageSnapshot([x, y, x + width, y + height])
  const encoded = image.encodeToBytes(encodedFormat(ck, format), quality)
  image.delete()
  if (encoded) return new Uint8Array(encoded)
  if (format !== 'JPG' && format !== 'WEBP') return null
  // This build of CanvasKit writes only PNG, so the browser's own canvas writes the others.
  const info = pixelInfo(ck, { width, height }, 'straight')
  const data = surface.getCanvas().readPixels(x, y, info)
  if (!(data instanceof Uint8Array)) return null
  return renderer.encodeRasterFallback({ data, width, height }, { format, quality })
}

/** Draws a page into an image file; null when CanvasKit cannot draw or encode one this large. */
export function drawPageImage(
  renderer: SkiaRenderer,
  page: PageDrawing,
  encoding: ImageEncoding
): Uint8Array | null {
  const { ck } = renderer
  const size = { width: page.frame.width, height: page.frame.height }
  const large = { width: size.width * SUPERSAMPLING, height: size.height * SUPERSAMPLING }
  return withSurface(ck, large, (drawn) => {
    drawPage(renderer, drawn, page)
    return withSurface(ck, size, (surface, pixels) => {
      const image = drawn.makeImageSnapshot()
      scaleDown(ck, image, surface, size)
      image.delete()
      const area = encoding.trimTransparent
        ? trimmedArea(pixels.toTypedArray() as Uint8Array, size)
        : { x: 0, y: 0, ...size }
      return encodeArea(renderer, surface, area, encoding)
    })
  })
}
