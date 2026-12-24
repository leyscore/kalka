import { resolvePasteTarget, type Editor } from '@kalka/core/editor'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { isDesignClipboardHTML } from './html'
import { copyAsItWas } from './page-copy'

/** A whole page lays out at a desktop window's width, as its author mostly designed it. */
const PAGE_VIEWPORT_WIDTH = 1440

/**
 * A whole page rather than a fragment: a saved file or page source carries a doctype or a head
 * with its styles. A selection copied from a browser comes wrapped in `<html><body>` but has
 * neither, and keeps the importer's own window width.
 */
export function isWholePage(html: string): boolean {
  if (/^\s*<!doctype\s+html/i.test(html)) return true
  const head = /<head[\s>][\s\S]*?<\/head>/i.exec(html)
  return head !== null && /<(?:style|link)[\s>]/i.test(head[0])
}

/** The part of a page someone copied, without what a browser puts around it on the clipboard. */
function copiedPart(html: string): string {
  const [, part] = /<!--\s*StartFragment\s*-->([\s\S]*?)<!--\s*EndFragment\s*-->/.exec(html) ?? []
  return (part || html).replace(/<\/?(?:html|head|body|meta)(?:\s[^>]*)?>/gi, '').trim()
}

/** Markup a person copied from a page or a code editor, rather than Kalka's or Figma's layers. */
export function isExternalHTML(html: string): boolean {
  return !isDesignClipboardHTML(html) && /<[a-z][\s\S]*>/i.test(html)
}

/** Source code copied as plain text that reads as HTML, such as a component from an editor. */
export function isHTMLSource(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.startsWith('<') && trimmed.endsWith('>') && /<[a-z][\w-]*[\s>/]/i.test(trimmed)
}

/** What HTML someone copied elsewhere is as layers, in a graph of their own. */
export interface PastedLayers {
  graph: SceneGraph
  roots: SceneNode[]
}

/** Words copied from a page or a mail are texts for a design, and need none of their code. */
function onlyTexts({ graph, root }: { graph: SceneGraph; root: SceneNode }): SceneNode[] | null {
  const texts = root.type === 'TEXT' ? [root] : graph.getChildren(root.id)
  const isWords = root.type === 'TEXT' || root.writtenElement === null
  if (!isWords || texts.length === 0 || texts.some(({ type }) => type !== 'TEXT')) return null
  return texts.flatMap(({ id }) => {
    graph.updateNode(id, { written: null, writtenElement: null })
    return graph.getNode(id) ?? []
  })
}

/**
 * External HTML as layers of an artboard that keeps its code, to go into `document`; null when
 * there is nothing to see in it. It is laid out in a page where nothing it holds can run.
 */
export async function layersOfExternalHTML(
  document: SceneGraph,
  html: string
): Promise<PastedLayers | null> {
  const { readWrittenImport } = await import('@kalka/core/tools')
  const isPage = isWholePage(html)
  const [, copiedWidth] = /<[a-z][^>]*\sdata-kalka-width="(\d+)"/i.exec(html) ?? []
  const reading = await readWrittenImport(document, isPage ? html : copiedPart(html), {
    // Rules for other widths are read as on the site.
    pageWidth: isPage ? Number(copiedWidth) || PAGE_VIEWPORT_WIDTH : undefined,
    windowWidth: copiedWidth ? Number(copiedWidth) : undefined
  })
  if (!reading) return null
  const { graph, root } = reading
  const texts = isPage || /<style[\s>]/i.test(html) ? null : onlyTexts(reading)
  return { graph, roots: texts ?? [graph.getNode(root.id) ?? root] }
}

/**
 * Pastes HTML in the page a layer is part of, when that page has code: as it is, where its CSS
 * lays it out. Whether it did.
 */
export async function pasteInPageCode(editor: Editor, html: string): Promise<boolean> {
  const { graph, state } = editor
  const { currentPageId } = state
  const parentId = resolvePasteTarget(editor)
  if (isWholePage(html) || parentId === currentPageId) return false
  const { codeLayer, insertWritten, layerCode } = await import('@kalka/core/tools')
  const page = codeLayer(graph, parentId)?.artboard.id
  const place = page === undefined ? null : codeLayer(graph, page)
  const code = place && layerCode(graph, place)?.html
  const part = copiedPart(html)
  const own = code ? copyAsItWas(part, code, parentId) : part
  const finish = editor.captureDocumentChange(currentPageId)
  const made = await insertWritten(graph, parentId, own).catch((error: unknown) => {
    finish()
    throw error
  })
  if (made?.length) editor.runLayoutForNode(currentPageId)
  const change = finish()
  if (!made?.length) return false
  const selectedBefore = [...state.selectedIds]
  const selected = made.map(({ id }) => id)
  editor.select(selected)
  editor.pushUndoStep({
    label: 'Paste',
    forward: () => {
      editor.restoreDocumentChange(change, 'after')
      editor.select(selected)
    },
    inverse: () => {
      editor.restoreDocumentChange(change, 'before')
      editor.select(selectedBefore)
    }
  })
  await editor.loadFontsForNodes(selected)
  editor.requestRender()
  return true
}

/** {@link layersOfExternalHTML} as Kalka's own clipboard data, which pastes at a place, as one step, selected. */
export async function externalHTMLAsDesignClipboard(
  document: SceneGraph,
  html: string
): Promise<string | null> {
  // Kalka's clipboard format carries the `.fig` codec, which only a paste needs.
  const { buildKalkaClipboardHTML } = await import('@kalka/core/clipboard')
  const layers = await layersOfExternalHTML(document, html)
  return layers && buildKalkaClipboardHTML(layers.roots, layers.graph)
}
