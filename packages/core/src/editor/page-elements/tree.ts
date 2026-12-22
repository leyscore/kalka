import type { HTMLSource } from '@kalka/engine'
import {
  keepsWrittenHTML,
  writtenArtboard,
  writtenSource,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/** An element of a page as its code has it, with the elements in it. */
export interface PageElement {
  id: number
  tag: string
  /** False for an element the browser added, such as a `<tbody>`, which no edit can change. */
  written: boolean
  attributes: Readonly<Partial<Record<string, string>>>
  children: PageElement[]
  /** The words in it, those of the elements in it too. */
  text: string
}

/** An element and all in it; undefined for an id that is no element of the page. */
export function readElement(source: HTMLSource, id: number): PageElement | undefined {
  const elements = new Map<number, PageElement>()
  const parents = new Map<number, number | null>()
  for (const node of source.elements(id)) {
    parents.set(node.id, node.parent)
    if (node.name !== undefined) {
      const element: PageElement = {
        id: node.id,
        tag: node.name,
        written: node.written,
        attributes: node.attributes ?? {},
        children: [],
        text: ''
      }
      elements.set(node.id, element)
      if (node.id !== id && node.parent !== null) elements.get(node.parent)?.children.push(element)
    }
    for (let at = node.text === undefined ? null : node.parent; at !== null;) {
      const around = elements.get(at)
      if (around) around.text += node.text
      at = around ? (parents.get(at) ?? null) : null
    }
  }
  return elements.get(id)
}

/** The element a layer stands for, and the artboard its page is. */
export interface LayerElement {
  artboard: SceneNode
  source: HTMLSource
  element: number
  tag: string | undefined
}

/** The element a layer of a page kept as it was written stands for; null for any other layer. */
export function layerElement(graph: SceneGraph, id: string): LayerElement | null {
  const layer = graph.getNode(id)
  if (!layer || layer.writtenElement === null || !keepsWrittenHTML()) return null
  const artboard = writtenArtboard(graph, layer)
  const source = artboard?.written && writtenSource(artboard.written)
  if (!artboard || !source) return null
  const element = layer.writtenElement
  return { artboard, source, element, tag: source.element(element)?.name }
}
