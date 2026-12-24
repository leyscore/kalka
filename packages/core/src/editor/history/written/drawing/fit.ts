import {
  collectScaleTree,
  rescaleNodeTreeFrom,
  writtenArtboard,
  writtenSource,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import Matrix from '@kalka/scene-graph/matrix'
import type { Size } from '@kalka/scene-graph/primitives'
import { scaledGeometryChanges } from '@kalka/scene-graph/resize'

import { roomAround } from '#core/editor/history/written/element'

import { DrawingCode } from './code'

/** What `node` had in the fields in which it differs from `other`. */
function changesFrom(other: SceneNode, node: SceneNode): Partial<SceneNode> {
  const keys = Object.keys(node) as (keyof SceneNode)[]
  return Object.fromEntries(
    keys.flatMap((key) => (node[key] === other[key] ? [] : [[key, node[key]]]))
  )
}

/**
 * Puts the layers of an SVG where the browser draws them now that it has another size than
 * `before`: its code stays as it is, and its `viewBox` says how that fills the new box. A layer
 * for which `isPlaced` holds is there already. Returns each layer's id with what it had before.
 */
export function fitDrawing(
  graph: SceneGraph,
  root: SceneNode,
  before: Size,
  isPlaced: (layer: SceneNode) => boolean
): [string, Partial<SceneNode>][] {
  const artboard = writtenArtboard(graph, root)
  const written = artboard?.written
  const source = written && writtenSource(written)
  if (!artboard || !source || root.writtenElement === null || root.childIds.length === 0) return []
  const room = roomAround(graph, artboard, root)
  const from = new DrawingCode(source, root.writtenElement, before, room).viewport
  const to = new DrawingCode(source, root.writtenElement, root, room).viewport
  const undo = Matrix.invert(from)
  if (!undo) return []
  const move = Matrix.multiply(to, undo)
  const [scaleX, , , , scaleY] = move
  if (!(scaleX >= 0.01 && scaleY >= 0.01)) return []

  const layers = graph.getChildren(root.id).filter((layer) => !isPlaced(layer))
  const trees = layers.map((layer) => collectScaleTree(graph, layer.id).map((it) => ({ ...it })))
  graph.applyDerivedLayoutDuring(() => {
    for (const originals of trees) {
      const [top] = originals
      if (Math.abs(scaleX - scaleY) < 1e-9) rescaleNodeTreeFrom(graph, originals, top.id, scaleX)
      else for (const layer of originals) stretch(graph, layer, scaleX, scaleY)
      graph.updateNode(top.id, Matrix.mapPoint(move, top))
    }
  })
  return trees.flat().flatMap((was) => {
    const now = graph.getNode(was.id)
    return now ? [[was.id, changesFrom(now, was)]] : []
  })
}

function stretch(graph: SceneGraph, layer: SceneNode, scaleX: number, scaleY: number): void {
  const width = layer.width * scaleX
  const height = layer.height * scaleY
  graph.updateNode(layer.id, {
    x: layer.x * scaleX,
    y: layer.y * scaleY,
    width,
    height,
    ...scaledGeometryChanges(layer, layer, { width, height })
  })
}
