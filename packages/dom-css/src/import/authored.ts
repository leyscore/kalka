import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { clipsBackgroundToText, writeLayerStyle } from '@kalka/scene-graph/css-model'

import type { DesignStyleDeclaration } from '../types'

const sameValue = (a: string, b: string | undefined) =>
  a.trim().toLowerCase() === b?.trim().toLowerCase()

/** What places a layer; where its parent places it by its coordinates, those are its place. */
const PLACEMENT_PROPERTIES = new Set(['position', 'left', 'top', 'right', 'bottom', 'inset'])

/**
 * A limit a placed box takes from the box it is placed in. On the page that box can be an
 * ancestor further up; here it is the parent layer, so the share would be of another size.
 */
const SIZE_LIMIT = /^(min|max)-(width|height)$/
const sharesContainer = (property: string, value: string) =>
  SIZE_LIMIT.test(property) && value.includes('%')

/**
 * Of the CSS an import noted as the layer's author wrote it, what the layer's fields do not
 * give back as written: the rest the fields hold already.
 */
export function authoredOverrides(graph: SceneGraph, node: SceneNode): DesignStyleDeclaration {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  const written = writeLayerStyle(node, { parent, css: (_field, literal) => literal })
  const kept: DesignStyleDeclaration = {}
  // An authored `position: relative` kept over the placement would offset the layer from where
  // the page put it by its own coordinates, again on every layout.
  const placed = written.position === 'absolute'
  // The `background` shorthand resets the clip the fields write for text filled by its background.
  const clippedToText = clipsBackgroundToText(written)
  for (const [property, value] of Object.entries(node.style)) {
    if (placed && PLACEMENT_PROPERTIES.has(property)) continue
    if (placed && sharesContainer(property, value)) continue
    if (clippedToText && property === 'background') continue
    // One width over a border on some sides only would draw the sides that have none.
    if (node.independentStrokeWeights && property === 'border-width') continue
    if (!sameValue(value, written[property])) kept[property] = value
  }
  return kept
}
