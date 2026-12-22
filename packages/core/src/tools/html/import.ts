import {
  WRITTEN_PAGE_CSS,
  writtenMarkup,
  type SceneGraph,
  type SceneNode,
  type WrittenHTML
} from '@kalka/scene-graph'

import { HTML_PAGE_WIDTH } from '#core/design-jsx/placement'
import { loadNewFaces } from '#core/text/prepare'
import { codePlace, writeCode } from '#core/tools/html/code'
import { addDrawing } from '#core/tools/html/drawing'
import { readCode, type CodeReading } from '#core/tools/html/reading'
import { withRemoteFiles } from '#core/tools/html/remote'
import { copySubtree } from '#core/tools/html/subtree'
import { nameTexts } from '#core/tools/html/texts'

export interface WrittenImportOptions {
  /** How wide the window of a whole page is; without it, the HTML is a part of one. */
  pageWidth?: number
  /** How wide the window around a part of a page is. */
  windowWidth?: number
  /** Names the artboard of a whole page, instead of `Desktop`. */
  name?: string
  /** Calls the import off, which then throws the signal's reason. */
  signal?: AbortSignal
}

/** A whole page as the browser draws it: its body is the artboard. */
async function readPage(
  graph: SceneGraph,
  code: WrittenHTML,
  width: number,
  name: string | undefined
): Promise<CodeReading | null> {
  const [{ htmlToSceneGraph }, { resolveHTMLImageReferences }] = await Promise.all([
    import('@kalka/dom-css'),
    import('#core/tools/html/images')
  ])
  const markup = resolveHTMLImageReferences(graph, writtenMarkup(code, width) ?? code.html, {
    shown: true
  })
  const read = await htmlToSceneGraph(`<style>${WRITTEN_PAGE_CSS}</style>${markup}`, {
    artboardName: name,
    compute: { viewportWidth: width, offline: true },
    addDrawing
  })
  const root = read.getPages().flatMap((page) => read.getChildren(page.id))[0]
  nameTexts(read, [root], code)
  return { graph: read, root }
}

/**
 * Reads HTML someone brings in, from a file, a site or the clipboard, for a document: its layers,
 * in a graph of their own, under an artboard that keeps the code. The files it takes from other
 * sites go in the document. Null when it has nothing to see.
 */
export async function readWrittenImport(
  into: SceneGraph,
  html: string,
  { pageWidth, windowWidth = HTML_PAGE_WIDTH, name, signal }: WrittenImportOptions = {}
): Promise<CodeReading | null> {
  signal?.throwIfAborted()
  const code = { html: (await withRemoteFiles(into, { html })).html }
  const read = () =>
    pageWidth === undefined
      ? readCode(into, { width: windowWidth, isElement: true }, code)
      : readPage(into, code, pageWidth, name)
  signal?.throwIfAborted()
  let reading = await read()
  // Text measured in another font than the page's has other widths.
  if (reading && (await loadNewFaces(reading.graph, into.interVersion))) reading = await read()
  signal?.throwIfAborted()
  reading?.graph.updateNode(reading.root.id, { written: code })
  return reading
}

/** {@link readWrittenImport} onto a page of the document. Returns the artboard. */
export async function importWritten(
  into: SceneGraph,
  pageId: string,
  html: string,
  { place, ...options }: WrittenImportOptions & { place?: Partial<SceneNode> } = {}
): Promise<SceneNode | null> {
  const reading = await readWrittenImport(into, html, options)
  if (!reading) return null
  const { graph, root } = reading
  if (place) graph.updateNode(root.id, place)
  for (const [hash, bytes] of graph.images) into.images.set(hash, bytes)
  return copySubtree(graph, graph.getNode(root.id) ?? root, into, pageId)
}

/**
 * Puts HTML someone brings in into the code of a page, in a layer that is part of one. Returns
 * the layers it made; null, changing nothing, where there is no code or the page refuses it.
 */
export async function insertWritten(
  into: SceneGraph,
  parentId: string,
  html: string
): Promise<SceneNode[] | null> {
  const place = { parent: parentId }
  if (!codePlace(into, place)) return null
  const code = await withRemoteFiles(into, { html })
  return writeCode(into, place, code.html)
}
