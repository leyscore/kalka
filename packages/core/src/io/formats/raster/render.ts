import type { CanvasKit } from 'canvaskit-wasm'

import type { SceneGraph } from '@kalka/scene-graph'
import type { RenderColorSpace } from '@kalka/scene-graph/color'
import { computeDescendantVisualBounds, type VisualBounds } from '@kalka/scene-graph/geometry'
import type { Size } from '@kalka/scene-graph/primitives'

import type { SkiaRenderer } from '#core/canvas'
import { getPageColor } from '#core/figma-api/page-backgrounds'
import { extractExportGraph, findPageId } from '#core/io/subgraph'

import { drawPageImage, type ImageFrame, type ExportFormat } from './draw'
import { prepareSelectionRenderGraph } from './selection'

interface RenderOptions {
  scale: number
  format: ExportFormat
  quality?: number
  colorSpace?: RenderColorSpace
  trimTransparent?: boolean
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
  ck: CanvasKit,
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string,
  nodeIds: string[],
  { scale, format, trimTransparent, ...options }: RenderOptions
): Uint8Array | null {
  if (nodeIds.some((id) => findPageId(graph, id) !== pageId)) {
    throw new Error('Raster export selection must stay on a single page')
  }
  const area = drawnArea(graph, nodeIds)
  if (!area) return null
  const width = Math.ceil(area.width * scale)
  const height = Math.ceil(area.height * scale)
  if (width <= 0 || height <= 0) return null

  // As in Figma, the layers are drawn alone: a blend mode or background blur among them works
  // on what they draw themselves, never on the layers around them on the page.
  const alone = extractExportGraph(graph, { scope: 'selection', nodeIds })
  if (!alone.pageId) return null
  prepareSelectionRenderGraph(graph, alone.graph, alone.pageId, nodeIds)
  const frame = { bounds: area.bounds, scale, width, height }
  const quality = options.quality ?? (format === 'PNG' ? 100 : 90)
  return drawPageImage(
    ck,
    renderer,
    { graph: alone.graph, pageId: alone.pageId, frame },
    { format, quality, trimTransparent }
  )
}

/**
 * The page region a thumbnail fitted into `width` by `height` pixels shows, and its size: the
 * page's layers, or only `nodeIds` of them, such as the layer set as the file's thumbnail.
 */
export function thumbnailFrame(
  graph: SceneGraph,
  pageId: string,
  width: number,
  height: number,
  nodeIds?: readonly string[]
): ThumbnailFrame | null {
  const page = graph.getNode(pageId)
  const area = page && drawnArea(graph, [...(nodeIds ?? page.childIds)])
  if (!area) return null
  const scale = Math.min(width / area.width, height / area.height)
  const pixels = (length: number) => Math.max(1, Math.round(length * scale))
  return { bounds: area.bounds, scale, width: pixels(area.width), height: pixels(area.height) }
}

const PNG = { format: 'PNG', quality: 100 } as const

export function renderThumbnail(
  ck: CanvasKit,
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string,
  width: number,
  height: number,
  nodeIds?: readonly string[]
): Uint8Array | null {
  const frame = thumbnailFrame(graph, pageId, width, height, nodeIds)
  if (!frame) return null
  // The page's own background, which the editor's page colour matches only while it is open.
  const background = getPageColor(graph.getNode(pageId))
  return drawPageImage(ck, renderer, { graph, pageId, frame, background }, PNG)
}

/** Draws a page region with `renderer`; `region.ts` gives it a renderer of its own. */
export function drawRegionToImage(
  ck: CanvasKit,
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string,
  bounds: VisualBounds,
  scale: number
): Uint8Array | null {
  const size = sizeOf(bounds)
  const width = Math.max(1, Math.round(size.width * scale))
  const height = Math.max(1, Math.round(size.height * scale))
  if (!graph.hasNode(pageId) || !Number.isFinite(width * height)) return null
  const frame = { bounds, scale, width, height }
  return drawPageImage(ck, renderer, { graph, pageId, frame, background: renderer.pageColor }, PNG)
}
