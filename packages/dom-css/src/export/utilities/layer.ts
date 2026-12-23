import type { DesignDocument, DesignElement, DesignNode } from '#dom-css/types'
import { fromUint8Array } from 'js-base64'

import { writtenArtboard, writtenSource, type SceneGraph } from '@kalka/scene-graph'
import { videoType } from '@kalka/scene-graph/images'

import { encodedImageDataURL, imageDataURL } from '../data-url'
import { SOURCE_ID_ATTR } from '../tidy/attributes'
import { utilityPageDocument } from './page'

/** A picture or a clip of the document, as the code of a page names it, inside an SVG file too. */
const REFERENCE = /kalka-image(:|%3A)([\w-]+)/gi

function withImages(graph: SceneGraph, text: string): string {
  return text.replaceAll(REFERENCE, (reference, colon: string, hash: string) => {
    const bytes = graph.images.get(hash)
    if (!bytes) return reference
    if (colon !== ':') return encodedImageDataURL(bytes)
    const clip = videoType(bytes)
    return clip ? `data:${clip};base64,${fromUint8Array(bytes)}` : imageDataURL(bytes)
  })
}

export interface WrittenLayerOptions {
  /** Marks each element with the id of its layer. */
  sourceIds?: boolean
}

/**
 * A layer of a page kept as it was written, by the page's own code: its rules as Tailwind
 * utilities. None for a layer that no code says, which is written as it is drawn.
 */
export function writtenLayerDocument(
  graph: SceneGraph,
  id: string,
  { sourceIds = false }: WrittenLayerOptions = {}
): DesignDocument | null {
  const layer = graph.getNode(id)
  if (!layer) return null
  const artboard = writtenArtboard(graph, layer)
  if (!artboard?.written || (layer !== artboard && layer.writtenElement === null)) return null
  const source = writtenSource(artboard.written)
  if (!source) return null
  const body = source.outline().find(({ kind }) => kind === 'body')?.id
  const layers = new Map<number, string>()
  for (const { node } of [{ node: artboard }, ...graph.flattenTree(artboard.id)]) {
    const element = node.writtenElement ?? (node === artboard ? body : undefined)
    if (element !== undefined && !layers.has(element)) layers.set(element, node.id)
  }
  const page = utilityPageDocument(source, {
    element: layer.writtenElement,
    layerOf: (element) => layers.get(element)
  })
  const shown = (node: DesignNode): DesignNode => {
    if (node.type === 'text') return { ...node, text: withImages(graph, node.text) }
    const attrs = Object.fromEntries(
      Object.entries(node.attrs).map(([name, value]) => [name, withImages(graph, value)])
    )
    if (sourceIds && node.sourceSceneNodeId) attrs[SOURCE_ID_ATTR] = node.sourceSceneNodeId
    const element: DesignElement = { ...node, attrs, children: node.children.map(shown) }
    return element
  }
  return { ...page, sourceGraph: graph, children: page.children.map(shown) }
}
