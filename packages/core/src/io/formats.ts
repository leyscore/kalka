import { selectionToJSX } from '@kalka/design-jsx'
import { figmaLosses } from '@kalka/fig'
import { parsePenFile } from '@kalka/pen'
import type { SceneGraph } from '@kalka/scene-graph'

import { defineFormat, nothingToExport } from './define'
import { exportFigFile, parseFigFile } from './formats/fig'
import type { PPTXExportOptions } from './formats/pptx'
import { headlessRenderNodes, renderNodesToImage, type RasterExportFormat } from './formats/raster'
import { renderNodesToSVG } from './formats/svg'
import { extractExportGraph, findPageId } from './subgraph'
import type {
  ExportRequest,
  FigWriteOptions,
  HTMLExportOptions,
  IOContext,
  IOFormatAdapter,
  NodeRasterRequest,
  RasterExportOptions,
  SVGExportOptions
} from './types'

type PageLayers = Pick<NodeRasterRequest, 'pageId' | 'nodeIds'>

/** The layers that a request asks for, all on one page: the first page's for a document. */
function layersOf({ graph, target }: ExportRequest): PageLayers {
  if (target.scope === 'document' || target.scope === 'page') {
    const page = target.scope === 'page' ? graph.getNode(target.pageId) : graph.getPages().at(0)
    if (!page) throw nothingToExport()
    return { pageId: page.id, nodeIds: page.childIds }
  }
  const nodeIds = target.scope === 'node' ? [target.nodeId] : target.nodeIds
  const [pageId, ...otherPages] = new Set(nodeIds.map((id) => findPageId(graph, id)))
  if (!pageId) throw nothingToExport()
  if (otherPages.length > 0) throw new Error('Export selection must stay on a single page')
  return { pageId, nodeIds }
}

/** What Figma will not show of a document, which its file keeps for Kalka as plugin data. */
function figWith(data: Uint8Array, graph: SceneGraph) {
  const warnings = figmaLosses(graph).map(({ css, count }) => {
    const uses = count === 1 ? '1 use' : `${count} uses`
    return `Figma will not show ${css} (${uses}); Kalka keeps it in the file.`
  })
  return warnings.length > 0 ? { data, warnings } : data
}

async function writeFig(
  graph: SceneGraph,
  { thumbnailPageId: pageId, renderThumbnail = false, documentName }: FigWriteOptions,
  { canvasKit: ck, renderer, rasterize }: IOContext
) {
  const thumbnail = { ck, renderer, rasterize, pageId, renderHeadlessThumbnail: renderThumbnail }
  return figWith(await exportFigFile(graph, { ...thumbnail, documentName }), graph)
}

export const figFormat = defineFormat<'fig', FigWriteOptions>({
  id: 'fig',
  label: 'Kalka Document',
  role: 'native-document',
  category: 'document',
  file: ['fig', 'application/octet-stream'],
  read: (data) => parseFigFile(data.slice().buffer, { populate: 'first-page' }),
  write: writeFig,
  export({ graph: source, target, fileName }, options, context) {
    const { graph, pageId } = extractExportGraph(source, target)
    const named = { thumbnailPageId: options.thumbnailPageId ?? pageId ?? undefined }
    // Named as asked, or else after the file it is written to.
    const documentName = options.documentName ?? fileName?.replace(/\.fig$/i, '')
    return writeFig(graph, { ...options, ...named, documentName }, context)
  }
})

/**
 * Kalka's own document: a folder of HTML pages, CSS, design tokens, and images. As one file it
 * is that folder zipped, `.kalka`; the desktop app also opens and saves the folder itself.
 */
export const kalkaFormat = defineFormat({
  id: 'kalka',
  label: 'Kalka Folder',
  role: 'native-document',
  category: 'document',
  file: ['kalka', 'application/zip'],
  read: async (data) => (await import('./formats/kalka')).readKalkaArchive(data),
  write: async (graph) => (await import('./formats/kalka')).writeKalkaArchive(graph)
})

export const penFormat = defineFormat({
  id: 'pen',
  label: 'Pencil Document',
  role: 'interchange-document',
  category: 'document',
  file: ['pen', 'application/json', 'text/plain'],
  readsMimeType: 'application/json',
  read: (data) => parsePenFile(new TextDecoder().decode(data))
})

/** An image drawn by the canvas's own engine when it can, or else by CanvasKit. */
function imageFormat<Id extends Lowercase<RasterExportFormat>>(
  id: Id,
  format: RasterExportFormat,
  mimeType: string
): IOFormatAdapter<Id> {
  return defineFormat<Id, RasterExportOptions>({
    id,
    label: format,
    role: 'derived-export',
    category: 'raster',
    file: [id, mimeType],
    settings: { scale: true, quality: format !== 'PNG', colorSpace: false },
    async export(request, { scale = 1, quality }, { rasterize, canvasKit, renderer }) {
      const { graph, target } = request
      const { pageId, nodeIds } = layersOf(request)
      const drawing = { scale, format, quality }
      const drawn = await rasterize?.({ graph, pageId, nodeIds, ...drawing })
      if (drawn) return drawn

      const trimTransparent = target.scope === 'page' || target.scope === 'document'
      const options = { ...drawing, trimTransparent }
      return canvasKit && renderer
        ? renderNodesToImage(canvasKit, renderer, graph, pageId, nodeIds, options)
        : headlessRenderNodes(graph, pageId, nodeIds, options)
    }
  })
}

export const pngFormat = imageFormat('png', 'PNG', 'image/png')
export const jpgFormat = imageFormat('jpg', 'JPG', 'image/jpeg')
export const webpFormat = imageFormat('webp', 'WEBP', 'image/webp')

export const svgFormat = defineFormat<'svg', SVGExportOptions>({
  id: 'svg',
  label: 'SVG',
  role: 'derived-export',
  category: 'vector',
  file: ['svg', 'image/svg+xml'],
  settings: { colorSpace: true },
  export(request, options) {
    const { pageId, nodeIds } = layersOf(request)
    return renderNodesToSVG(request.graph, pageId, nodeIds, options)
  }
})

export const pdfFormat = defineFormat({
  id: 'pdf',
  label: 'PDF',
  role: 'derived-export',
  category: 'vector',
  file: ['pdf', 'application/pdf'],
  async export(request, _options, { printPDF }) {
    const { graph } = request
    const { pageId, nodeIds } = layersOf(request)
    const printed = await printPDF?.({ graph, pageId, nodeIds })
    if (printed) return printed
    const { renderNodesToPDF } = await import('./formats/pdf')
    return renderNodesToPDF(graph, pageId, nodeIds)
  }
})

/** The frames that become slides: a whole presentation has those of every page. */
function slidesOf(request: ExportRequest): PageLayers {
  if (request.target.scope !== 'document') return layersOf(request)
  const nodeIds = request.graph.getPages().flatMap(({ childIds }) => childIds)
  return { ...layersOf(request), nodeIds }
}

export const pptxFormat = defineFormat<'pptx', PPTXExportOptions>({
  id: 'pptx',
  label: 'PowerPoint',
  role: 'derived-export',
  category: 'print',
  file: ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  async export(request, options, context) {
    const { pageId, nodeIds } = slidesOf(request)
    const { renderNodesToPPTX } = await import('./formats/pptx')
    const drawnWith = { ...options, context: options.context ?? context }
    return renderNodesToPPTX(request.graph, pageId, nodeIds, drawnWith)
  }
})

export const jsxFormat = defineFormat({
  id: 'jsx',
  label: 'JSX',
  role: 'derived-export',
  category: 'code',
  file: ['jsx', 'text/plain', 'text/jsx'],
  exports: 'layers',
  export({ graph, target }) {
    if (target.scope === 'node') return selectionToJSX([target.nodeId], graph)
    return target.scope === 'selection' ? selectionToJSX(target.nodeIds, graph) : ''
  }
})

export const tailwindJSXFormat = defineFormat({
  id: 'tailwind-jsx',
  label: 'Tailwind JSX',
  role: 'derived-export',
  category: 'code',
  file: ['jsx', 'text/plain', 'text/jsx'],
  async export(request) {
    const { nodeIds } = layersOf(request)
    const [{ sceneNodesToTailwindJSX }, { vectorElement }] = await Promise.all([
      import('@kalka/dom-css/export'),
      import('#core/io/formats/html/vectors')
    ])
    return sceneNodesToTailwindJSX(request.graph, nodeIds, { vectorElement })
  }
})

export const htmlFormat = defineFormat<'html', HTMLExportOptions>({
  id: 'html',
  label: 'HTML',
  role: 'derived-export',
  category: 'code',
  file: ['html', 'text/html'],
  async export(request, { pretty = true, ...options }) {
    const { nodeIds } = layersOf(request)
    const { renderNodesToHTML } = await import('./formats/html')
    // A file is for people to read: indented, unless the caller asks for compact output.
    const page = { ...options, pretty }
    const { html, assets } = await renderNodesToHTML(request.graph, nodeIds, page, request.fileName)
    return { data: html, assets }
  }
})

/** Every format, in the order that lists show them. */
export const BUILTIN_IO_FORMATS = [
  figFormat,
  kalkaFormat,
  penFormat,
  pngFormat,
  jpgFormat,
  webpFormat,
  svgFormat,
  pdfFormat,
  pptxFormat,
  jsxFormat,
  tailwindJSXFormat,
  htmlFormat
] as const

export type BuiltinIOFormatId = (typeof BUILTIN_IO_FORMATS)[number]['id']
