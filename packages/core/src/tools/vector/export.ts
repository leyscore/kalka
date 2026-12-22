import { fromUint8Array } from 'js-base64'
import * as v from 'valibot'

import { computeBounds } from '@kalka/scene-graph/geometry'

import type { FigmaAPI } from '#core/figma-api'
import type { RasterExportFormat } from '#core/io/formats/raster'
import { number, oneOf, text, textList } from '#core/tools/input'
import { notFound, type ToolFailure } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

const NOTHING_VISIBLE: ToolFailure = { error: 'No visible nodes to export' }

const RASTER_MIME = {
  PNG: 'image/png',
  JPG: 'image/jpeg',
  WEBP: 'image/webp'
} as const satisfies Record<RasterExportFormat, string>

const exportInputs = {
  ids: v.optional(
    textList('Node IDs to export. Omit to export all top-level nodes on the current page.')
  ),
  path: v.optional(
    text('Write exported data to this path instead of returning it (requires KALKA_MCP_ROOT)')
  )
}

/** Scale inputs shared by every tool that returns a raster image to a model. */
export const rasterScaleInputs = {
  scale: v.optional(
    number('Export scale multiplier before the maximum-edge limit is applied (default: 1)', {
      min: 0.1,
      max: 4
    }),
    1
  ),
  maxEdge: v.optional(
    number(
      'Maximum output width or height in pixels. Preserves aspect ratio and never upscales. Defaults to 1280 for bounded model input.',
      { min: 64, max: 4096 }
    ),
    1280
  )
}

/** The scale a call asked for, and the longest an edge of the image may be. */
export type RasterLimits = Record<'scale' | 'maxEdge', number>

/** The scale to draw content at whose longest edge is `longest`; 0 when there is nothing to draw. */
export const boundedRasterScale = (longest: number, { scale, maxEdge }: RasterLimits): number =>
  longest > 0 ? Math.min(scale, maxEdge / longest) : 0

/** What a call exports: the layers it names, or everything on the page. */
const exportedIds = ({ currentPage }: FigmaAPI, ids: string[] | undefined): string[] =>
  ids ?? currentPage.children.map(({ id }) => id)

const fileOf = (mimeType: string, data: Uint8Array) => ({
  mimeType,
  base64: fromUint8Array(data),
  byteLength: data.length
})

interface RasterSize {
  width: number
  height: number
  /** Pixels per unit of the document. */
  scale: number
}

/** An image as a tool returns it to a model. */
export type RasterFile = ReturnType<typeof fileOf> & RasterSize

export function rasterFile(
  data: Uint8Array,
  size: RasterSize,
  format: RasterExportFormat = 'PNG'
): RasterFile {
  return { ...fileOf(RASTER_MIME[format], data), ...size }
}

export const exportSVG = defineTool({
  name: 'export_svg',
  description: 'Return nodes as SVG markup, in the result. Changes nothing in the document.',
  execution: RUN.readAsync,
  exposure: { webmcp: false },
  input: v.strictObject(exportInputs),
  async execute(figma, { ids }) {
    const { renderNodesToSVG } = await import('#core/io/formats/svg')
    const svg = renderNodesToSVG(figma.graph, figma.currentPageId, exportedIds(figma, ids))
    return svg ? { svg } : NOTHING_VISIBLE
  }
})

export const exportPDF = defineTool({
  name: 'export_pdf',
  description:
    'Return nodes as a vector PDF document, base64-encoded in the result. Text remains selectable, paths stay sharp at any zoom. Changes nothing in the document.',
  execution: RUN.readAsync,
  output: 'file',
  exposure: { webmcp: false },
  input: v.strictObject(exportInputs),
  async execute(figma, { ids }) {
    const { renderNodesToPDF } = await import('#core/io/formats/pdf')
    const pdf = await renderNodesToPDF(figma.graph, figma.currentPageId, exportedIds(figma, ids))
    return pdf?.length ? fileOf('application/pdf', pdf) : NOTHING_VISIBLE
  }
})

export const exportImage = defineTool({
  name: 'export_image',
  description:
    'Return nodes as a raster image (PNG, JPG, or WEBP), base64-encoded in the result, to check a design visually. Changes nothing in the document.',
  execution: RUN.readAsync,
  output: 'file',
  exposure: { webmcp: false },
  input: v.strictObject({
    ...exportInputs,
    format: v.optional(oneOf(['PNG', 'JPG', 'WEBP'], 'Image format'), 'PNG'),
    ...rasterScaleInputs
  }),
  async execute(figma, args) {
    if (!figma.exportImage) return { error: 'Image export is not available in this environment' }

    const ids = exportedIds(figma, args.ids)
    const layers = []
    for (const id of ids) {
      const layer = figma.getNodeById(id)
      if (!layer) return notFound(id)
      layers.push(layer)
    }
    if (!layers.some((layer) => layer.visible)) return NOTHING_VISIBLE

    const { width, height } = computeBounds(layers.map((layer) => layer.absoluteBoundingBox))
    const scale = boundedRasterScale(Math.max(width, height), args)
    if (scale <= 0) return NOTHING_VISIBLE

    const image = await figma.exportImage(ids, { scale, format: args.format })
    if (!image?.length) return { error: 'The renderer returned no image for these nodes' }
    const [wide, high] = [width, height].map((side) => Math.ceil(side * scale))
    return rasterFile(image, { width: wide, height: high, scale }, args.format)
  }
})
