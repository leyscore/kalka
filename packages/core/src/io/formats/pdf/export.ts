import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { computeContentBounds } from '#core/io/formats/raster'
import { renderNodesToSVG } from '#core/io/formats/svg'

export interface PDFExportOptions {
  title?: string
}

/** A page still to print: a drawing, and the size it is printed at. */
interface PrintedPage extends Size {
  drawing: Element
}

/** The page that shows the given layers, as large as they are; null when there is none to show. */
function pageOf(graph: SceneGraph, pageId: string, nodeIds: string[]): PrintedPage | null {
  const bounds = computeContentBounds(graph, nodeIds)
  if (!bounds) return null
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  if (width <= 0 || height <= 0) return null
  const markup = renderNodesToSVG(graph, pageId, nodeIds, { xmlDeclaration: false })
  if (!markup) return null
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml')
  if (parsed.querySelector('parsererror')) return null
  return { drawing: parsed.documentElement, width, height }
}

/** Prints pages into one file as they come, each drawn before the next; null without a page. */
async function print(
  pages: Iterable<PrintedPage | null>,
  { title }: PDFExportOptions
): Promise<Uint8Array | null> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')])
  let file: InstanceType<typeof jsPDF> | undefined
  for (const page of pages) {
    if (!page) continue
    const { drawing, width, height } = page
    const orientation = width > height ? 'landscape' : 'portrait'
    const format = [width, height]
    if (file) file.addPage(format, orientation)
    else file = new jsPDF({ orientation, unit: 'pt', format, compress: true })
    await svg2pdf(drawing, file, { x: 0, y: 0, width, height })
  }
  if (!file) return null
  if (title) file.setProperties({ title })
  return new Uint8Array(file.output('arraybuffer'))
}

/** A PDF of one page that shows the given layers. */
export async function renderNodesToPDF(
  graph: SceneGraph,
  pageId: string,
  nodeIds: string[],
  options: PDFExportOptions = {}
): Promise<Uint8Array | null> {
  return print([pageOf(graph, pageId, nodeIds)], options)
}

/** Top-level layers Figma's Export frames to PDF prints, one to a page. */
const PRINTED_FRAME_TYPES: ReadonlySet<SceneNode['type']> = new Set([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SECTION'
])

/** A frame of the document and the page it is on. */
export interface DocumentFrame {
  pageId: string
  nodeId: string
}

/** Every visible top-level frame of the document, page by page, in the layers panel's order. */
export function documentFrames(graph: SceneGraph): DocumentFrame[] {
  return graph.getPages().flatMap((page) =>
    graph
      .getChildren(page.id)
      .filter((node) => node.visible && PRINTED_FRAME_TYPES.has(node.type))
      .toReversed()
      .map((node) => ({ pageId: page.id, nodeId: node.id }))
  )
}

function* framePages(graph: SceneGraph, frames: readonly DocumentFrame[]) {
  for (const { pageId, nodeId } of frames) yield pageOf(graph, pageId, [nodeId])
}

/**
 * One PDF with a page per frame, each the size of its frame, as Figma's File › Export frames to
 * PDF; null when no frame has a size.
 */
export async function renderFramesToPDF(
  graph: SceneGraph,
  frames: readonly DocumentFrame[],
  options: PDFExportOptions = {}
): Promise<Uint8Array | null> {
  return print(framePages(graph, frames), options)
}
