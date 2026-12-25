import type { SceneGraph } from '@kalka/scene-graph'
import { computeDescendantVisualBounds, type VisualBounds } from '@kalka/scene-graph/geometry'
import type { Size } from '@kalka/scene-graph/primitives'

import type { SkiaRenderer } from '#core/canvas'
import type { LayersOfPage, PageRef } from '#core/document-refs'
import { getPageColor } from '#core/figma-api/page-backgrounds'
import { extractExportGraph, findPageId } from '#core/io/subgraph'

import {
  drawPageImage,
  type ExportFormat,
  type ImageEncoding,
  type ImageFrame,
  type ScaledArea
} from './draw'
import { prepareSelectionRenderGraph } from './selection'

/** A page, or only some of its layers, such as the one set as the file's thumbnail. */
export interface ThumbnailSubject extends PageRef {
  nodeIds?: readonly string[]
}

/** An image file to write: `scale` pixels to each one of the page, as good as its format allows. */
export interface LayerImage extends Partial<ImageEncoding> {
  format: ExportFormat
  scale: number
  /** Draws only this many pixels from the top of what is taller. */
  tallest?: number
}

/** What a thumbnail shows of the page, and its size in pixels. */
export type ThumbnailFrame = ImageFrame

/** The area layers draw in on their page, what overflows them included; null when empty. */
export function computeContentBounds(graph: SceneGraph, nodeIds: string[]): VisualBounds | null {
  return computeDescendantVisualBounds(
    nodeIds,
    (id) => graph.getNode(id),
    (id) => graph.getAbsolutePosition(id)
  )
}

function sizeOf({ minX, minY, maxX, maxY }: VisualBounds): Size {
  return { width: maxX - minX, height: maxY - minY }
}

/** What layers draw, with its size; null when they draw nothing with an area. */
export function drawnArea(graph: SceneGraph, nodeIds: string[]) {
  const bounds = computeContentBounds(graph, nodeIds)
  const size = bounds && sizeOf(bounds)
  return size && size.width > 0 && size.height > 0 ? { bounds, ...size } : null
}

/** The given layers as an image file, over transparency; null when they draw nothing. */
export function renderNodesToImage(
  renderer: SkiaRenderer,
  { graph, pageId, nodeIds }: LayersOfPage,
  { scale, format, quality = format === 'PNG' ? 100 : 90, trimTransparent, tallest }: LayerImage
): Uint8Array | null {
  if (nodeIds.some((id) => findPageId(graph, id) !== pageId)) {
    throw new Error('Raster export selection must stay on a single page')
  }
  const area = drawnArea(graph, nodeIds)
  if (!area) return null
  const width = Math.ceil(area.width * scale)
  const height = Math.min(Math.ceil(area.height * scale), tallest ?? Infinity)
  if (width <= 0 || height <= 0) return null

  // As in Figma, the layers are drawn alone: a blend mode or background blur among them works
  // on what they draw themselves, never on the layers around them on the page.
  const alone = extractExportGraph(graph, { scope: 'selection', nodeIds })
  if (!alone.pageId) return null
  const copy = { graph: alone.graph, pageId: alone.pageId }
  prepareSelectionRenderGraph(graph, copy, nodeIds)
  const frame = { bounds: area.bounds, scale, width, height }
  return drawPageImage(renderer, { ...copy, frame }, { format, quality, trimTransparent })
}

/** The page region a thumbnail that fits `within` some pixels shows, and its own size. */
export function thumbnailFrame(
  { graph, pageId, nodeIds }: ThumbnailSubject,
  within: Size
): ThumbnailFrame | null {
  const page = graph.getNode(pageId)
  const area = page && drawnArea(graph, [...(nodeIds ?? page.childIds)])
  if (!area) return null
  const scale = Math.min(within.width / area.width, within.height / area.height)
  const pixels = (length: number) => Math.max(1, Math.round(length * scale))
  return { bounds: area.bounds, scale, width: pixels(area.width), height: pixels(area.height) }
}

const PNG = { format: 'PNG', quality: 100 } as const

/** A small picture of a page over its background, or null for an empty page. */
export function renderThumbnail(
  renderer: SkiaRenderer,
  subject: ThumbnailSubject,
  within: Size
): Uint8Array | null {
  const frame = thumbnailFrame(subject, within)
  if (!frame) return null
  const { graph, pageId } = subject
  // The page's own background, which the editor's page colour matches only while it is open.
  const background = getPageColor(graph.getNode(pageId))
  return drawPageImage(renderer, { graph, pageId, frame, background }, PNG)
}

export type PageRegion = PageRef & ScaledArea

/** An image of one rectangle of a page. The caller owns the renderer. */
export function drawRegionToImage(
  renderer: SkiaRenderer,
  { graph, pageId, bounds, scale }: PageRegion
): Uint8Array | null {
  const area = sizeOf(bounds)
  const pixels = (length: number) => Math.max(1, Math.round(length * scale))
  const [width, height] = [pixels(area.width), pixels(area.height)]
  if (!graph.hasNode(pageId) || !Number.isFinite(width * height)) return null
  const frame = { bounds, scale, width, height }
  return drawPageImage(renderer, { graph, pageId, frame, background: renderer.pageColor }, PNG)
}
