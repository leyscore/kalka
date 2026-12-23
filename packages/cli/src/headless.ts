import { readFile } from 'node:fs/promises'

import { SkiaRenderer } from '@kalka/core/canvas'
import { FigmaAPI } from '@kalka/core/figma-api'
import { BUILTIN_IO_FORMATS, IORegistry, initCanvasKit } from '@kalka/core/io'
import { populateAllFigPages, populateFigPage } from '@kalka/core/io/formats/fig'
import { readKalkaFolder } from '@kalka/core/io/formats/kalka'
import { createCanvasKitRasterCodec, headlessRenderNodes } from '@kalka/core/io/formats/raster'
import { computeAllLayouts, installTextMeasurer } from '@kalka/core/layout'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { isFolder, readFolderFiles } from '#cli/kalka-folder'
import { stop } from '#cli/output'
import { prepareBrowserLayout, useBrowserLayout } from '#cli/render/layout'

export { initCanvasKit }

export const io = new IORegistry(BUILTIN_IO_FORMATS)

/** Lays out a document, or one page of it, with its fonts when the browser does it. */
async function layOut(graph: SceneGraph, pageId?: string): Promise<void> {
  await prepareBrowserLayout(graph)
  computeAllLayouts(graph, pageId)
}

async function readDocumentAt(path: string): Promise<SceneGraph> {
  if (await isFolder(path)) return readKalkaFolder(await readFolderFiles(path))
  const data = new Uint8Array(await readFile(path))
  return (await io.readDocument({ name: path, data })).graph
}

/** Loads a document file or Kalka folder. A `.fig` loads its first page; the others come later. */
export async function loadDocument(path: string): Promise<SceneGraph> {
  const graph = await readDocumentAt(path)
  await layOut(graph)
  return graph
}

/** Loads the pages of a `.fig` that were left for later: one of them, or all. */
export async function loadPages(graph: SceneGraph, pageId?: string): Promise<void> {
  const loaded = pageId ? populateFigPage(graph, pageId) : populateAllFigPages(graph)
  if (loaded) await layOut(graph, pageId)
}

/** Loads a document with all its pages. */
export async function loadWholeDocument(path: string): Promise<SceneGraph> {
  const graph = await loadDocument(path)
  await loadPages(graph)
  return graph
}

/** Loads a whole document to work on, laid out by the browser as on the canvas. */
export function openDocument(path: string): Promise<SceneGraph> {
  useBrowserLayout()
  return loadWholeDocument(path)
}

/** Lays out a document a command made, by the browser when it is there. */
export async function layOutNew(graph: SceneGraph): Promise<void> {
  useBrowserLayout()
  await layOut(graph)
}

let textMeasurer: Promise<void> | null = null

async function installCanvasKitMeasurer(): Promise<void> {
  const canvasKit = await initCanvasKit()
  const surface = canvasKit.MakeSurface(1, 1)
  if (!surface) throw new Error('CanvasKit could not make a surface to measure text')
  const renderer = new SkiaRenderer(canvasKit, surface)
  await renderer.loadFonts()
  installTextMeasurer((layer, maxWidth) => renderer.measureTextNode(layer, maxWidth))
}

/**
 * Measures the text that a script or tool lays out as the app does, with CanvasKit and the fonts
 * it loads, not with the estimate, which knows neither line breaks nor wrapping. Call it once the
 * document is loaded: it keeps the layout of its file, and only later edits are measured.
 */
export async function measureTextHeadlessly(): Promise<void> {
  textMeasurer ??= installCanvasKitMeasurer()
  try {
    await textMeasurer
  } catch (error) {
    textMeasurer = null
    throw error
  }
}

/** A Figma API on a document outside the app, which draws and reads images with CanvasKit. */
export async function createHeadlessFigma(graph: SceneGraph): Promise<FigmaAPI> {
  const figma = new FigmaAPI(graph)
  const rasterCodec = createCanvasKitRasterCodec(await initCanvasKit())
  const exportImage: FigmaAPI['exportImage'] = (nodeIds, { pageId, ...image }) =>
    headlessRenderNodes({ graph, pageId: pageId ?? figma.currentPageId, nodeIds }, image)
  return Object.assign(figma, { rasterCodec, exportImage })
}

/** The named page, or the first page without a name. */
function findPage(graph: SceneGraph, name: string | undefined): SceneNode | undefined {
  const pages = graph.getPages()
  return name ? pages.find((page) => page.name === name) : pages[0]
}

/** The named page, or the first page without a name; ends the run when there is none. */
export function requirePage(graph: SceneGraph, name?: string): SceneNode {
  const page = findPage(graph, name)
  if (page) return page
  if (!name) return stop('Document has no pages.')
  const names = graph.getPages().map((candidate) => `"${candidate.name}"`)
  return stop(`Page "${name}" not found. Available pages: ${names.join(', ') || 'none'}.`)
}

/** Which pages an RPC command reads. A page of a large `.fig` can take minutes to load. */
function pagesRead(command: string, args: Map<string, unknown>): 'none' | 'one' | 'all' {
  switch (command) {
    case 'pages':
    case 'variables':
      return 'none'
    case 'tokens':
      // Variables are read with the document itself, so CSS needs no page.
      return args.get('format') === 'dtcg' ? 'all' : 'none'
    case 'tree':
      return 'one'
    case 'find':
    case 'query':
      return args.get('page') ? 'one' : 'all'
    default:
      return 'all'
  }
}

/** Loads the pages an RPC command reads. They keep the geometry that the file saved. */
export function prepareDocumentForRPC(graph: SceneGraph, command: string, request?: unknown): void {
  const args = new Map(Object.entries(request ?? {}))
  const pages = pagesRead(command, args)
  if (pages === 'all' && populateAllFigPages(graph)) computeAllLayouts(graph)
  if (pages !== 'one') return
  const name = args.get('page')
  const page = findPage(graph, typeof name === 'string' ? name : undefined)
  if (page && populateFigPage(graph, page.id)) computeAllLayouts(graph, page.id)
}
