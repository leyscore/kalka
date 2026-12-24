import { isEqual } from 'es-toolkit'

import type { SceneNode, VectorNetwork } from '@kalka/scene-graph'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Vector } from '@kalka/scene-graph/primitives'
import { transformVectorNetwork } from '@kalka/scene-graph/vector-network'

import { svg, type SVGNode } from '#core/io/formats/svg/node'
import { geometryBlobToSVGPath, round, vectorNetworkToSVGPaths } from '#core/io/formats/svg/paths'

/** A network as it would be in a square of one unit, whatever size its layer has. */
function inUnits(node: SceneNode, network: VectorNetwork): VectorNetwork {
  const { vertices, segments } = transformVectorNetwork(
    Matrix.scaled(1 / (node.width || 1), 1 / (node.height || 1)),
    network
  )
  const near = ({ x, y }: Vector) => ({ x: round(x, 3), y: round(y, 3) })
  return {
    vertices: vertices.map((vertex) => ({ ...near(vertex) })),
    segments: segments.map(({ start, end, tangentStart, tangentEnd }) => ({
      start,
      end,
      tangentStart: near(tangentStart),
      tangentEnd: near(tangentEnd)
    })),
    regions: []
  }
}

/** Whether an edit drew a shape anew, rather than move or resize it. */
export function isRedrawn(was: SceneNode, now: SceneNode): boolean {
  if (!now.vectorNetwork || was.vectorNetwork === now.vectorNetwork) return false
  if (!was.vectorNetwork) return true
  return !isEqual(inUnits(was, was.vectorNetwork), inUnits(now, now.vectorNetwork))
}

/** Path data for what a layer draws, through `place`. */
export function outlineData(node: SceneNode, place: Mat3, decimals: number): string {
  if (node.vectorNetwork)
    return vectorNetworkToSVGPaths(
      transformVectorNetwork(place, node.vectorNetwork),
      decimals
    ).join('')
  return node.fillGeometry
    .map(({ commandsBlob }) => geometryBlobToSVGPath(commandsBlob, decimals))
    .join('')
}

/** The element a new layer in an SVG is written as, at its own origin and without its paint. */
export function newElement(node: SceneNode): SVGNode {
  const { width, height } = node
  switch (node.type) {
    case 'GROUP':
    case 'FRAME':
      return svg('g', {})
    case 'RECTANGLE':
      return svg('rect', { width, height })
    case 'ELLIPSE':
      return svg('ellipse', { cx: width / 2, cy: height / 2, rx: width / 2, ry: height / 2 })
    case 'TEXT':
      // Layers place the top of a text a font size above its baseline.
      return svg('text', { x: 0, y: node.fontSize }, node.text.replaceAll(/\s*\n\s*/g, ' '))
    default:
      return svg('path', { d: outlineData(node, Matrix.identity(), 2) })
  }
}
