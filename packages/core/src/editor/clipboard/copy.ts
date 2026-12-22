import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { buildFigmaClipboardHTML } from '#core/clipboard'
import type { EditorContext } from '#core/editor/types'

import {
  captureClipboardSnapshot,
  type ClipboardNodeTree,
  type ClipboardSnapshot
} from './snapshot'

export type { ClipboardSnapshot } from './snapshot'

export interface CopyOptions {
  /** Copy properties: the same layers, marked so Paste skips them and Paste properties reads them. */
  properties?: boolean
}

/** What goes on the clipboard, and `snapshot`, which this app pastes from while it is there. */
export interface ClipboardPayload {
  snapshot?: ClipboardSnapshot
  html: string
  plainText: string
}

/**
 * A document of the copied layers and all they refer to by id: components, styles and variables.
 * The Figma payload is written from it, whatever becomes of the layers meanwhile.
 */
function documentOf(source: SceneGraph, snapshot: ClipboardSnapshot): SceneGraph {
  const { nodes, componentDependencies, styleDefinitions, variableDependencies } = snapshot
  const graph = new SceneGraph()
  graph.documentColorSpace = source.documentColorSpace
  graph.interVersion = source.interVersion
  graph.images = snapshot.images
  const add = (layer: ClipboardNodeTree) => {
    // Children first: storing a layer locks it in tests, freezing what its fields hold.
    layer.children?.forEach(add)
    graph.setNodeRaw(layer)
  }
  ;[...nodes, ...componentDependencies, ...styleDefinitions].forEach(add)
  graph.indexInstances()
  const { collections, variables } = variableDependencies
  for (const collection of collections) graph.variableCollections.set(collection.id, collection)
  for (const variable of variables) graph.variables.set(variable.id, variable)
  return graph
}

export function createClipboardCopyActions(ctx: EditorContext) {
  /** Copies layers for this app, for Figma, and as their names for anything that takes text. */
  async function prepareCopy(
    layers: SceneNode[],
    { properties }: CopyOptions = {}
  ): Promise<ClipboardPayload> {
    if (layers.length === 0) return { html: '', plainText: '' }
    const snapshot = captureClipboardSnapshot(ctx.graph, layers)
    if (properties) snapshot.properties = true
    const { nodes } = snapshot
    const plainText = nodes.map(({ name }) => name).join('\n')
    const kind = properties ? 'STYLE_PROPERTIES' : 'UNKNOWN'
    const html = await buildFigmaClipboardHTML(nodes, documentOf(ctx.graph, snapshot), kind)
    if (!html) throw new Error('Could not encode selection for the clipboard')
    return { html, plainText, snapshot }
  }

  return { prepareCopy }
}
