import { drawnLayers, type SceneGraph, type SceneNode, type Vector } from '@kalka/scene-graph'
import {
  getAxisAlignedWorldBounds,
  getNodeLocalMatrix,
  getWorldHandles,
  getWorldMatrix,
  type LayerReader
} from '@kalka/scene-graph/coordinate'
import { radToDeg, turningPoint } from '@kalka/scene-graph/geometry'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect } from '@kalka/scene-graph/primitives'

import type { RotationPreview, ViewportTransform } from './types'

/** The layer as it is shown: turned to the previewed angle while its handle is dragged. */
export function projectedNode(node: SceneNode, preview?: RotationPreview | null): SceneNode {
  return preview?.nodeId === node.id ? { ...node, rotation: preview.angle } : node
}

/** A layer's turn and flips alone, for a caller that places it itself. */
export function nodeOrientationMatrix(node: SceneNode, preview?: RotationPreview | null): Mat3 {
  return getNodeLocalMatrix(projectedNode(node, preview), { x: 0, y: 0 })
}

/** Maps the canvas onto the screen. */
export function viewportMatrix({ panX, panY, zoom }: ViewportTransform): Mat3 {
  return Matrix.multiply(Matrix.translated(panX, panY), Matrix.scaled(zoom, zoom))
}

function mapBack(matrix: Mat3, point: Vector): Vector | null {
  const inverse = Matrix.invert(matrix)
  return inverse && Matrix.mapPoint(inverse, point)
}

function isMirrored([xx, yx, , xy, yy]: Mat3): boolean {
  return xx * yy - yx * xy < 0
}

/**
 * Measures layers as they are shown, for one drawing or one pointer event. Make a new one when the
 * preview changes.
 */
export function createSceneGeometry(graph: SceneGraph, preview?: RotationPreview | null) {
  const shown = (node: SceneNode) => projectedNode(node, preview)
  const reader: LayerReader = {
    shiftOf: drawnLayers(graph).shiftOf,
    getNode(id) {
      const node = graph.getNode(id)
      return node && shown(node)
    }
  }
  const worldMatrix = (node: SceneNode) => getWorldMatrix(shown(node), reader)
  const screenMatrix = (node: SceneNode, viewport: ViewportTransform) =>
    Matrix.multiply(viewportMatrix(viewport), worldMatrix(node))

  /** Which way each axis of the layer points, counting its own flips and those around it. */
  function reflections(node: SceneNode): Vector {
    const signs = { x: 1, y: 1 }
    for (
      let layer: SceneNode | undefined = node;
      layer;
      layer = layer.parentId ? graph.getNode(layer.parentId) : undefined
    ) {
      if (layer.flipX) signs.x = -signs.x
      if (layer.flipY) signs.y = -signs.y
    }
    return signs
  }

  return {
    node: shown,
    reflections,
    worldMatrix,
    screenMatrix,
    localMatrix: (node: SceneNode) => getNodeLocalMatrix(shown(node)),
    toWorld: (node: SceneNode, point: Vector) => Matrix.mapPoint(worldMatrix(node), point),
    toLocal: (node: SceneNode, point: Vector) => mapBack(worldMatrix(node), point),
    toScreen: (node: SceneNode, point: Vector, viewport: ViewportTransform) =>
      Matrix.mapPoint(screenMatrix(node, viewport), point),
    screenToLocal: (node: SceneNode, point: Vector, viewport: ViewportTransform) =>
      mapBack(screenMatrix(node, viewport), point),
    bounds: (node: SceneNode) => getAxisAlignedWorldBounds(shown(node), reader),
    handles: (node: SceneNode, box?: Rect) => getWorldHandles(shown(node), reader, box),

    /** A move in the layer's axes, as it goes on the canvas. */
    direction(node: SceneNode, { x, y }: Vector): Vector {
      const [xx, yx, , xy, yy] = worldMatrix(node)
      return { x: xx * x + yx * y, y: xy * x + yy * y }
    },

    /** The layer's box on the canvas read the right way round, so that a label on it is too. */
    unreflectedWorldMatrix(node: SceneNode): Mat3 {
      const world = worldMatrix(node)
      const mirror = reflections(node)
      const start = Matrix.mapPoint(world, {
        x: mirror.x < 0 ? node.width : 0,
        y: mirror.y < 0 ? node.height : 0
      })
      const [xx, yx, , xy, yy, , ...last] = world
      return [xx * mirror.x, yx * mirror.y, start.x, xy * mirror.x, yy * mirror.y, start.y, ...last]
    },

    rotationOrigin: (node: SceneNode) =>
      Matrix.mapPoint(worldMatrix(node), turningPoint(shown(node))),

    /** -1 where a mirrored layer turns against its stored angle. */
    rotationDirection: (node: SceneNode): 1 | -1 => (isMirrored(worldMatrix(node)) ? -1 : 1),

    /** The angle of the layer's x axis on the canvas, clockwise in degrees. */
    rotation(node: SceneNode): number {
      const [xx, , , xy] = worldMatrix(node)
      return radToDeg(Math.atan2(xy, xx))
    }
  }
}

export type SceneGeometry = ReturnType<typeof createSceneGeometry>
