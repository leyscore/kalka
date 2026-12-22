import type { HTMLEditRefusal, HTMLSource } from '@kalka/engine'
import {
  editWritten,
  keepsWrittenHTML,
  LAYER_MARK,
  readingWritten,
  writtenArtboard,
  writtenSource,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { styleSheets } from '#core/tools/html/page-css'
import { readAgain } from '#core/tools/html/reading'

/**
 * The code of a page kept as it was written, as agents read and change it: they get the author's
 * own HTML, and what they send back goes in the code, which the layers are then read from.
 */

const MARKED = new RegExp(` ${LAYER_MARK}="(\\d+)"`, 'g')
const ANY_MARK = new RegExp(`\\s${LAYER_MARK}\\s*=\\s*(?:"[^"]*"|'[^']*')`, 'g')

/** A layer that has code: its artboard, and the element it stands for. */
export interface CodeLayer {
  artboard: SceneNode
  /** The document itself for an artboard, whose style sheets are part of it. */
  element: number
}

function documentId(source: HTMLSource): number {
  return source.outline()[0].id
}

function bodyId(source: HTMLSource): number {
  return source.outline().find((node) => node.kind === 'body')?.id ?? documentId(source)
}

/** The code of a layer; null for one that has none of its own, or while no code is kept. */
export function codeLayer(graph: SceneGraph, id: string): CodeLayer | null {
  const node = graph.getNode(id)
  if (!node || !keepsWrittenHTML()) return null
  const artboard = writtenArtboard(graph, node)
  const source = artboard?.written && writtenSource(artboard.written)
  if (!artboard || !source) return null
  if (node === artboard || node.id === artboard.id) return { artboard, element: documentId(source) }
  return node.writtenElement === null ? null : { artboard, element: node.writtenElement }
}

/**
 * A layer's code as its author wrote it, each element that is a layer marked with its id. A layer
 * inside a page comes with the page's style sheets, which style it too.
 */
export function layerCode(
  graph: SceneGraph,
  { artboard, element }: CodeLayer
): { html: string; pageCSS?: string } | null {
  const { written } = artboard
  const source = written && writtenSource(written)
  if (!source) return null
  const layers = new Map<string, string>()
  for (const { node } of [{ node: artboard }, ...graph.flattenTree(artboard.id)]) {
    const own = String(node.writtenElement)
    if (node.writtenElement !== null && !layers.has(own)) layers.set(own, node.id)
  }
  const html = source.marked(element, LAYER_MARK).replace(MARKED, (_mark, own: string) => {
    const layer = layers.get(own)
    return layer === undefined ? '' : ` ${LAYER_MARK}="${layer}"`
  })
  if (element === documentId(source)) return { html }
  const pageCSS = styleSheets(written.html).trim()
  return pageCSS ? { html, pageCSS } : { html }
}

/** Code from an agent without the layer ids {@link layerCode} added to it. */
function unmarked(html: string): string {
  return html.replace(ANY_MARK, '')
}

/** Where code goes in a page: in place of a layer, or in one, before one of its layers. */
export type CodePlace = { replace: string } | { parent: string; index?: number }

/** The layer code is written in or over, when the page's own code can take it. */
export function codePlace(graph: SceneGraph, place: CodePlace): CodeLayer | null {
  return codeLayer(graph, 'replace' in place ? place.replace : place.parent)
}

/** The element of the first layer from `index` on that has one; null to write after the last. */
function elementFrom(graph: SceneGraph, parent: string, index: number | undefined): number | null {
  if (index === undefined) return null
  const next = graph.getChildren(parent).slice(index)
  return next.find((child) => child.writtenElement !== null)?.writtenElement ?? null
}

/**
 * Writes HTML in a page's code and reads its layers again. Returns the layers it made or changed
 * whole; null when the page refuses it, everything being then as it was.
 */
export async function writeCode(
  graph: SceneGraph,
  place: CodePlace,
  html: string
): Promise<SceneNode[] | null> {
  const layer = codePlace(graph, place)
  const written = layer?.artboard.written
  if (!layer || !written) return null
  const { artboard, element } = layer
  const refusals: (HTMLEditRefusal | undefined)[] = []
  const edited = editWritten(written, (source) => {
    const code = unmarked(html)
    if ('replace' in place) {
      refusals.push(source.edit({ op: 'replace', id: element, html: code }))
      return
    }
    const id = element === documentId(source) ? bodyOf(source, artboard) : element
    const before = elementFrom(graph, place.parent, place.index)
    refusals.push(source.edit({ op: 'insert', id, before, html: code }))
  })
  if (refusals.some((refusal) => refusal !== undefined)) return null
  const made = await readAgain(graph, artboard, edited)
  // The person edited the page meanwhile: what they changed stays, and this goes in after it.
  if (made === 'outdated') return writeCode(graph, place, html)
  if (!made) return null
  const target = 'replace' in place ? graph.getNode(place.replace) : undefined
  return target ? [target] : made
}

/** The element whose children are an artboard's: its own, or the page's body. */
function bodyOf(source: HTMLSource, artboard: SceneNode): number {
  return artboard.writtenElement ?? bodyId(source)
}

/**
 * Edits the code of an artboard and reads its layers again; `unseen` says the change shows in none
 * of them, such as a color under the pointer. False, everything being as it was, when `change`
 * says the page refused it or there is nothing left to see.
 */
export async function editPageCode(
  graph: SceneGraph,
  artboardId: string,
  change: (source: HTMLSource, artboard: SceneNode) => { refused: boolean; unseen: boolean }
): Promise<boolean> {
  const artboard = graph.getNode(artboardId)
  if (!artboard?.written) return false
  const outcome = { refused: false, unseen: false }
  const edited = editWritten(artboard.written, (source) => {
    Object.assign(outcome, change(source, artboard))
  })
  if (outcome.refused) return false
  if (edited === artboard.written) return true
  if (outcome.unseen) {
    readingWritten(graph, () => graph.updateNode(artboard.id, { written: edited }))
    return true
  }
  const made = await readAgain(graph, artboard, edited)
  if (made === 'outdated') return editPageCode(graph, artboardId, change)
  return made !== null
}
