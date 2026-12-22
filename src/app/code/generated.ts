import { renderNodesToHTML, vectorElement } from '@kalka/core/io'
import { selectionToJSXWithLayers } from '@kalka/design-jsx'
import { sceneNodesToTailwindJSXWithLayers } from '@kalka/dom-css/export'
import { keepsWrittenHTML, type SceneGraph } from '@kalka/scene-graph'

import { formatHTML } from './format-html'
import type { JSXSource } from './source'

/** Generated code and the layer behind each of its elements, in pre-order. */
export interface GeneratedCode {
  code: string
  layerIds: ReadonlyArray<string | null>
}

/** Something to start from, for new layers written with nothing selected. */
const NEW_LAYER: GeneratedCode = {
  code: '<Frame name="New frame" w={320} h={240} fill="#ffffff" />',
  layerIds: []
}

/** The selection as editable Design JSX, or as read-only Tailwind JSX. */
export function generatedCodeFor(
  source: JSXSource,
  graph: SceneGraph,
  nodeIds: string[]
): GeneratedCode {
  if (nodeIds.length === 0) return NEW_LAYER
  if (source === 'design-jsx') return selectionToJSXWithLayers(nodeIds, graph)
  // Vector layers are drawn as SVG, as the HTML export draws them.
  return sceneNodesToTailwindJSXWithLayers(graph, nodeIds, { vectorElement })
}

/**
 * HTML as the export writes it. Images stay external, or their data URLs would bury the code.
 * Layer links follow JSX syntax only, so none are listed.
 */
async function exportedHTML(
  graph: SceneGraph,
  nodeIds: string[],
  html: 'fragment' | 'standalone'
): Promise<GeneratedCode> {
  const exported = await renderNodesToHTML(graph, nodeIds, { html, assets: 'external' })
  // A page kept as it was written is shown as its author laid it out.
  const written = keepsWrittenHTML() && html === 'standalone' && graph.getNode(nodeIds[0])?.written
  return { code: written ? exported.html : formatHTML(exported.html), layerIds: [] }
}

/** The selection as the HTML and CSS Kalka exports, shown read-only. */
export function selectionHTMLCode(graph: SceneGraph, nodeIds: string[]) {
  return exportedHTML(graph, nodeIds, 'fragment')
}

/**
 * Whole layers of a page as the standalone HTML page Kalka exports: classes for what layers
 * share, and none of the editor's attributes.
 */
export function pageHTMLCode(graph: SceneGraph, nodeIds: string[]) {
  return exportedHTML(graph, nodeIds, 'standalone')
}
