import { chunk } from 'es-toolkit/array'

import {
  findInstanceAncestor,
  FITTED_CONTAINER_TYPES,
  getAxisAlignedWorldBounds,
  getWorldMatrix,
  recordInstanceOverride,
  rescaleNodeTree,
  slotPropertyId,
  TRANSFORM_FIELDS,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import type { Mat3 } from '@kalka/scene-graph/matrix'
import type { Rect } from '@kalka/scene-graph/primitives'
import { computeConstrainedResizeChanges, createResizeSnapshot } from '@kalka/scene-graph/resize'

import type { LayerHandle } from '#core/figma-api/layer'
import {
  followed,
  overriding,
  stored,
  type MethodTable,
  type PropertyTable,
  type Writable
} from '#core/figma-api/property'
import { computeAbsoluteRenderBounds } from '#core/figma-api/render-bounds'
import {
  containerTransform,
  setContainerTransform,
  withFigmaRotation,
  withOrigin
} from '#core/figma-api/transform'
import type { FigmaTransform } from '#core/figma-api/types'
import { figmaRotation } from '#core/geometry/figma'

const UNCHANGED = 1e-12

/** A coefficient without the noise that turning a layer leaves on whole numbers. */
function withoutNoise(value: number): number {
  const whole = Math.round(value)
  return Math.abs(value - whole) < UNCHANGED ? whole + 0 : value
}

function toFigma(matrix: Mat3): FigmaTransform {
  const [toX, toY] = chunk(matrix.map(withoutNoise), 3)
  return [toX, toY] as FigmaTransform
}

/** The transform a file gave the layer, as long as no edit has moved it since. */
function transformFromFile({ source }: SceneNode): Mat3 | null {
  const { rawTransform: given } = source.fig
  const moved = TRANSFORM_FIELDS.some((field) => source.editedFields.includes(field))
  if (!given || moved) return null
  return [given.m00, given.m01, given.m02, given.m10, given.m11, given.m12, 0, 0, 1]
}

/** Figma places a layer by its top-left corner in its container, wherever rotation takes it. */
const placeOf = ({ laidOut, scene }: LayerHandle): Mat3 => containerTransform(laidOut, scene)

/**
 * Moves or turns a layer as Figma's plugin API does: its transform into its container keeps
 * whatever `change` leaves of it, so the corner stays put unless moved, and the groups around it
 * refit.
 */
function transform(layer: LayerHandle, change: (matrix: Mat3) => Mat3): void {
  layer.requireEditable()
  const { scene, node } = layer
  setContainerTransform(scene, node, change(containerTransform(node, scene)))
  layer.refitGroups(node.parentId)
}

/** A property that reads one thing off a layer's transform and writes it back. */
function placed<Value>(
  name: string,
  get: (layer: LayerHandle) => Value,
  put: (matrix: Mat3, value: Value) => Mat3
): Writable<Value> {
  return followed(name, 'relative-transform', {
    get,
    set: (layer, value) => transform(layer, (matrix) => put(matrix, value))
  })
}

export const placeProperties = {
  id: { get: ({ id }) => id },
  /** A slot frame reads as `'SLOT'`, as Figma's `SlotNode` does. */
  type: {
    get: ({ node }): SceneNode['type'] | 'SLOT' => (slotPropertyId(node) ? 'SLOT' : node.type)
  },
  name: stored('name'),
  removed: { get: ({ scene, id }) => !scene.hasNode(id) },
  expanded: overriding('expanded'),
  x: placed(
    'x',
    (layer) => placeOf(layer)[2],
    (matrix, x) => withOrigin(matrix, x, matrix[5])
  ),
  y: placed(
    'y',
    (layer) => placeOf(layer)[5],
    (matrix, y) => withOrigin(matrix, matrix[2], y)
  ),
  width: { get: ({ laidOut }) => laidOut.width },
  height: { get: ({ laidOut }) => laidOut.height },
  // Figma turns a layer counterclockwise about its top-left corner.
  rotation: placed(
    'rotation',
    ({ node, scene }) => {
      const given = transformFromFile(node)
      // The angle of a file is not rounded, so that it is written back as it came.
      if (given) return Math.atan2(-given[3], given[0]) * (180 / Math.PI)
      return figmaRotation(containerTransform(node, scene))
    },
    withFigmaRotation
  ),
  relativeTransform: placed<FigmaTransform>(
    'relativeTransform',
    ({ laidOut: node, scene }) => {
      const parent = scene.getNode(node.parentId ?? '')
      // Children of groups report a transform into the container, as Figma does.
      const inGroup = !!parent && FITTED_CONTAINER_TYPES.has(parent.type)
      return toFigma((!inGroup && transformFromFile(node)) || containerTransform(node, scene))
    },
    (_matrix, [toX, toY]) => [...toX, ...toY, 0, 0, 1]
  ),
  absoluteTransform: { get: ({ laidOut, scene }) => toFigma(getWorldMatrix(laidOut, scene)) },
  absoluteBoundingBox: {
    get: ({ laidOut, scene }): Rect => getAxisAlignedWorldBounds(laidOut, scene)
  },
  absoluteRenderBounds: {
    get: ({ laidOut, scene }): Rect | null => computeAbsoluteRenderBounds(scene, laidOut)
  }
} satisfies PropertyTable

function everythingInside(scene: SceneGraph, id: string): SceneNode[] {
  return scene.getChildren(id).flatMap((child) => [child, ...everythingInside(scene, child.id)])
}

/** What stops following its content once a layer is given a size, as in Figma. */
function fixedSizing(node: SceneNode): Partial<SceneNode> {
  const fixed: Partial<SceneNode> = {}
  if (node.type === 'TEXT' && ['HEIGHT', 'WIDTH_AND_HEIGHT'].includes(node.textAutoResize)) {
    fixed.textAutoResize = 'NONE'
  }
  if (node.layoutMode === 'HORIZONTAL' || node.layoutMode === 'VERTICAL') {
    if (node.primaryAxisSizing !== 'FIXED') fixed.primaryAxisSizing = 'FIXED'
    if (node.counterAxisSizing !== 'FIXED') fixed.counterAxisSizing = 'FIXED'
  }
  return fixed
}

/**
 * Resizes a layer keeping its top-left corner, as Figma's does, though it turns about its center.
 * With `constrained`, the layers inside follow their constraints without their sizes becoming
 * overrides; those of an instance do however it is resized, as in Figma. The groups around the
 * layer refit once, after the corner is back in place.
 */
function resize(layer: LayerHandle, width: number, height: number, constrained: boolean): void {
  layer.requireEditable()
  const { scene, node } = layer
  const corner = containerTransform(node, scene)
  const before = { width: node.width, height: node.height }
  const follows = constrained || node.type === 'INSTANCE'
  const inside = new Map(
    (follows ? everythingInside(scene, node.id) : []).map((child) => [
      child.id,
      createResizeSnapshot(child)
    ])
  )

  const size = { width, height }
  const changes = { ...size, ...fixedSizing(node) }
  scene.updateNode(node.id, changes)
  if (inside.size > 0 && before.width > 0 && before.height > 0) {
    const moves = computeConstrainedResizeChanges(scene, node.id, before, size, inside)
    for (const [id, move] of moves) scene.updateNode(id, move)
  }
  recordInstanceOverride(scene, node.id, Object.keys(changes))
  transform(layer, () => corner)
}

export const placeMethods = {
  resize: (layer, width: number, height: number): void => resize(layer, width, height, true),
  resizeWithoutConstraints: (layer, width: number, height: number): void =>
    resize(layer, width, height, false),
  rescale(layer, scale: number): void {
    layer.requireEditable()
    const { scene, node } = layer
    if (node.parentId && findInstanceAncestor(scene, node.parentId)) {
      throw new Error('This property cannot be overridden in an instance: size')
    }
    rescaleNodeTree(scene, node.id, scale)
  }
} satisfies MethodTable
