import { jsxNodeFields, parseJSXAttributes, sceneNodeToJSX } from '#design-jsx/index'

import { SceneGraph, type Fill, type NodeType, type SceneNode } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

type Fields = Partial<SceneNode>

/** A layer to draw, and those in it. */
export type Drawing = [type: NodeType, fields?: Fields, ...inner: Drawing[]]

export const BLACK: Color = { r: 0, g: 0, b: 0, a: 1 }

export const paint = (color: Color): Fill => ({
  type: 'SOLID',
  color,
  opacity: color.a,
  visible: true
})

/** Draws a layer, on the first page unless it goes in another one. */
export function draw(
  graph: SceneGraph,
  [type, fields, ...inner]: Drawing,
  parentId = graph.getPages()[0].id
): SceneNode {
  const layer = graph.createNode(type, parentId, fields)
  for (const drawing of inner) draw(graph, drawing, layer.id)
  return layer
}

/** The JSX of a drawing on a page of its own. */
export function jsxOf(...drawing: Drawing): string {
  const graph = new SceneGraph()
  return sceneNodeToJSX(draw(graph, drawing).id, graph)
}

/** What the attributes of an element give to its layer. */
export const attributesOf = (
  type: 'FRAME' | 'TEXT',
  attributes: string,
  graph = new SceneGraph()
): ReturnType<typeof jsxNodeFields> =>
  jsxNodeFields(graph, type, parseJSXAttributes(attributes), graph.getPages()[0].id)
