import type { Path, PathBuilder } from 'canvaskit-wasm'
import { omit } from 'es-toolkit/object'

import type { Fill, SceneGraph, SceneNode, Stroke } from '@kalka/scene-graph'
import { copyFill, copyFills } from '@kalka/scene-graph/copy'
import { parseSVGPath } from '@kalka/scene-graph/parse-path'

import {
  makeBooleanSourcePath,
  makeStrokeOutlinePath,
  nodePathTransform,
  visibleStrokes
} from './boolean'
import type { Studio } from './drawing'
import type { SkiaRenderer } from './renderer'

export type VectorFlattenProps = Pick<
  SceneNode,
  'name' | 'x' | 'y' | 'width' | 'height' | 'fills' | 'vectorNetwork'
>

/** Turns a finished path into a vector where the path is, or null when it covers nothing. */
export function vectorFromPath(
  { ck }: SkiaRenderer,
  outline: PathBuilder
): Omit<VectorFlattenProps, 'name' | 'fills'> | null {
  const [x, y, right, bottom] = outline.getBounds()
  if (right <= x || bottom <= y) {
    outline.delete()
    return null
  }
  const path = outline.transform(ck.Matrix.translated(-x, -y)).detachAndDelete()
  const vectorNetwork = parseSVGPath(path.toSVGString())
  path.delete()
  return { x, y, width: right - x, height: bottom - y, vectorNetwork }
}

/** Joins the path of every layer into one vector, or none when a layer has no path to give. */
function joinNodes(
  studio: Studio,
  nodes: readonly SceneNode[],
  fills: Fill[],
  pathOf: (studio: Studio, node: SceneNode) => Path | null
): VectorFlattenProps | null {
  const { r } = studio
  const joined = new r.ck.PathBuilder()
  for (const node of nodes) {
    const path = pathOf(studio, node)
    if (!path) {
      joined.delete()
      return null
    }
    joined.addPath(path, nodePathTransform(r, node))
    path.delete()
  }
  const vector = vectorFromPath(r, joined)
  return vector && { name: 'Flatten', fills, ...vector }
}

/** Figma's Flatten: the layers' shapes and strokes as one vector, in the first layer's fills. */
export const flattenNodesToVectorProps = (studio: Studio, nodes: readonly SceneNode[]) =>
  joinNodes(studio, nodes, copyFills(nodes[0].fills), makeBooleanSourcePath)

/** The outline of a stroke is filled with the stroke's paints, as Figma's Outline stroke does. */
export function strokesAsFills(strokes: readonly Stroke[]): Fill[] {
  return strokes.map((stroke) =>
    copyFill(omit(stroke, ['weight', 'align', 'cap', 'join', 'dashPattern']))
  )
}

/** The strokes of the first layer that has any, looking into each before going to the next. */
function firstStrokes(graph: SceneGraph, nodes: readonly SceneNode[]): Stroke[] {
  for (const node of nodes) {
    const own = visibleStrokes(node)
    if (own.length > 0) return own
    const children = node.childIds.flatMap((id) => graph.getNode(id) ?? [])
    const inside = firstStrokes(
      graph,
      children.filter(({ visible }) => visible)
    )
    if (inside.length > 0) return inside
  }
  return []
}

/** Figma's Outline stroke: what the layers' strokes cover as one vector, in the strokes' paints. */
export const outlineStrokeNodesToVectorProps = (studio: Studio, nodes: readonly SceneNode[]) =>
  joinNodes(studio, nodes, strokesAsFills(firstStrokes(studio.graph, nodes)), makeStrokeOutlinePath)
