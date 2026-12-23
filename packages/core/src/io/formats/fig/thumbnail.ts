import type { CanvasKit } from 'canvaskit-wasm'
import { toUint8Array } from 'js-base64'

import { pngSize } from '@kalka/fig'
import type { SceneGraph } from '@kalka/scene-graph'
import type { Color, Rect, Size } from '@kalka/scene-graph/primitives'

import type { SkiaRenderer } from '#core/canvas'
import { IS_BROWSER, IS_TAURI } from '#core/constants/environment'
import { getPageColor } from '#core/figma-api/page-backgrounds'
import { renderThumbnail, thumbnailFrame, type ThumbnailFrame } from '#core/io/formats/raster'
import type { NodeRasterizer } from '#core/io/types'

/** The engines that may draw a file's thumbnail, and the page to show. */
export interface FigThumbnailOptions {
  ck?: CanvasKit
  renderer?: SkiaRenderer
  /** The engine that draws the canvas, which draws the thumbnail when it can. */
  rasterize?: NodeRasterizer
  /** The page the thumbnail shows; the cover page when absent. */
  pageId?: string
  renderHeadlessThumbnail?: boolean
}

export interface FigThumbnail {
  png: Uint8Array
  size: Size
  /** The part of the page it shows; empty when nothing could be drawn. */
  region: Rect
  /** The color of the page it shows. */
  background: Color
}

/** Figma fits a file's thumbnail in a square of this many pixels. */
const SQUARE = { width: 512, height: 512 }

/** A transparent pixel: Figma refuses a file without a thumbnail. */
const BLANK_PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='

/** What a thumbnail shows: a page, or only some of its layers. */
interface Subject {
  pageId: string
  nodeIds?: string[]
}

interface NamedPage {
  id: string
  name: string
}

/** The page named "Cover", as Figma's users mark it, else the first whose name mentions one. */
export function findFigThumbnailPageId(pages: readonly NamedPage[]): string | undefined {
  let mentioned: string | undefined
  for (const { id, name } of pages) {
    const words = name.toLocaleLowerCase()
    if (words.trim() === 'cover') return id
    if (words.includes('cover')) mentioned ??= id
  }
  return mentioned
}

/** The layer someone set as the file's thumbnail, while it is still at the top of a page. */
function chosenLayer(graph: SceneGraph): Subject | null {
  const layer = graph.thumbnailNodeId ? graph.getNode(graph.thumbnailNodeId) : undefined
  const page = layer?.parentId ? graph.getNode(layer.parentId) : undefined
  return layer && page?.type === 'CANVAS' ? { pageId: page.id, nodeIds: [layer.id] } : null
}

function thumbnailSubject(graph: SceneGraph, pageId: string | undefined): Subject | null {
  if (pageId) return { pageId }
  const chosen = chosenLayer(graph)
  if (chosen) return chosen
  const cover = findFigThumbnailPageId(graph.getPages(true))
  return cover ? { pageId: cover } : null
}

/** Whether anything here draws thumbnails. Without a window, CanvasKit is loaded for it. */
const hasEngine = ({ rasterize, renderer, renderHeadlessThumbnail }: FigThumbnailOptions) =>
  !!rasterize || !!renderer || (!!renderHeadlessThumbnail && !IS_BROWSER && !IS_TAURI)

/** Draws a file's thumbnail with the first engine that can; a blank pixel when none does. */
export async function figThumbnail(
  graph: SceneGraph,
  options: FigThumbnailOptions
): Promise<FigThumbnail> {
  const subject = thumbnailSubject(graph, options.pageId)
  const background = getPageColor(subject ? graph.getNode(subject.pageId) : undefined)
  // Measuring a page reads every layer on it, which a draft no engine draws can do without.
  const frame = subject && hasEngine(options) && thumbnailFrame({ graph, ...subject }, SQUARE)
  const png = frame && (await draw(graph, subject, frame, options))
  if (!png)
    return {
      png: toUint8Array(BLANK_PIXEL),
      size: { width: 1, height: 1 },
      region: { x: 0, y: 0, width: 0, height: 0 },
      background
    }
  const { minX: x, minY: y, maxX, maxY } = frame.bounds
  return {
    png,
    // Engines round sizes their own way, so the image itself says how large it is.
    size: pngSize(png) ?? { width: frame.width, height: frame.height },
    region: { x, y, width: maxX - x, height: maxY - y },
    background
  }
}

async function draw(
  graph: SceneGraph,
  { pageId, nodeIds }: Subject,
  { scale }: ThumbnailFrame,
  { rasterize, renderer, renderHeadlessThumbnail }: FigThumbnailOptions
): Promise<Uint8Array | null> {
  const page = graph.getNode(pageId)
  if (rasterize && page) {
    const background = { ...getPageColor(page), a: 1 }
    const layers = nodeIds ?? page.childIds
    try {
      const request = { graph, pageId, nodeIds: layers, scale, format: 'PNG', background } as const
      const png = await rasterize(request)
      if (png) return png
    } catch (error) {
      // A failed drawing must not cost the user their save: the next engine tries.
      console.warn('Could not draw the .fig thumbnail:', error)
    }
  }
  if (renderer) return renderThumbnail(renderer, { graph, pageId, nodeIds }, SQUARE)
  // CanvasKit loaded for this alone draws whole pages only.
  if (!renderHeadlessThumbnail || nodeIds || IS_BROWSER || IS_TAURI) return null
  const { headlessRenderThumbnail } = await import('#core/io/formats/raster')
  return headlessRenderThumbnail({ graph, pageId }, SQUARE)
}
