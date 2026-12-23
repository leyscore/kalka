import * as v from 'valibot'

import type { SceneGraph, WrittenHTML } from '@kalka/scene-graph'
import { computeImageHash } from '@kalka/scene-graph/images'

/** Where a `.fig` keeps the code of its pages written as HTML, below Kalka's own folder. */
export const WRITTEN_PAGES_FILE = 'pages.json'

/** The code of an artboard written as HTML, which the records of a `.fig` have no place for. */
export interface WrittenPage {
  /** The GUID of the artboard's record. */
  id: string
  /** The GUID of the layer directly on the page that the artboard is, or is in. */
  top: string
  written: WrittenHTML
  /** The element of the artboard, then of each layer in it, depth first; null for none. */
  elements: Array<number | null>
}

const element = v.pipe(v.number(), v.integer())

const savedPages = v.object({
  /** The SHA-1 of the records this code goes with. */
  records: v.string(),
  pages: v.array(
    v.object({
      id: v.string(),
      top: v.string(),
      written: v.object({ html: v.string(), ids: v.optional(v.array(element)) }),
      elements: v.array(v.nullable(element))
    })
  )
})

/** Every layer of an artboard, itself first, in the order `elements` has them. */
const layersOf = (graph: SceneGraph, artboardId: string) => [
  graph.getNode(artboardId),
  ...graph.flattenTree(artboardId).map(({ node }) => node)
]

/** The layer directly on the page that this one is, or is in. */
function topmostLayer(graph: SceneGraph, id: string) {
  let top = graph.getNode(id)
  while (top?.parentId && graph.getNode(top.parentId)?.type !== 'CANVAS')
    top = graph.getNode(top.parentId)
  return top
}

/** The code of the artboards written as HTML, by the GUIDs their records are saved under. */
export function writtenPagesOf(
  graph: SceneGraph,
  guidOf: (id: string) => string | undefined
): WrittenPage[] {
  return graph.nodesSetting('written').flatMap(({ id, written }) => {
    const top = topmostLayer(graph, id)
    const [own, topmost] = [guidOf(id), top && guidOf(top.id)]
    if (!written || !own || !topmost) return []
    const elements = layersOf(graph, id).map((layer) => layer?.writtenElement ?? null)
    return [{ id: own, top: topmost, written, elements }]
  })
}

/**
 * Gives an artboard its code back. When its layers aren't those the code was saved with, as after
 * a component it uses was edited, it stays drawn from its layers.
 */
export function restoreWrittenPage(graph: SceneGraph, artboardId: string, page: WrittenPage): void {
  const layers = layersOf(graph, artboardId)
  if (layers.length !== page.elements.length) return
  for (const [index, layer] of layers.entries()) {
    const writtenElement = page.elements[index]
    if (layer && writtenElement !== null) graph.updateNode(layer.id, { writtenElement })
  }
  graph.updateNode(artboardId, { written: page.written })
}

/** The file that keeps the code of these pages beside the records they are drawn as. */
export function encodeWrittenPages(records: Uint8Array, pages: readonly WrittenPage[]): Uint8Array {
  const saved = { records: computeImageHash(records), pages }
  return new TextEncoder().encode(JSON.stringify(saved))
}

/**
 * The code of the pages of a file. None when its records changed since Kalka wrote the two
 * together: Figma, or a Kalka that knew nothing of this file, saved it, and the code may no longer
 * say what the layers do.
 */
export function decodeWrittenPages(
  file: Uint8Array | undefined,
  records: () => Uint8Array | undefined
): WrittenPage[] {
  if (!file) return []
  const read = v.safeParse(
    v.pipe(v.string(), v.parseJson(), savedPages),
    new TextDecoder().decode(file)
  )
  if (!read.success) {
    console.warn('Could not read the code of the pages in a .fig file:', v.flatten(read.issues))
    return []
  }
  const bytes = records()
  return bytes && computeImageHash(bytes) === read.output.records ? read.output.pages : []
}
