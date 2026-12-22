import { pick } from 'es-toolkit'

import type { SceneNode } from '@kalka/scene-graph'

import {
  createVectorFrameChildren,
  resolveVectorFramePlacement,
  type SVGVectorizeResult
} from '#core/vector/vectorize'

import { restoreSubtree, snapshotSubtree } from './history/subtree'
import type { EditorContext } from './types'

/** What the frame of paths takes from the layer it stands in for: all but its image. */
const KEPT_FIELDS = [
  'name',
  'visible',
  'locked',
  'opacity',
  'blendMode',
  'effects',
  'rotation',
  'flipX',
  'flipY',
  'strokes',
  'strokeStyleId',
  'strokeCap',
  'strokeJoin',
  'strokeMiterLimit',
  'dashPattern',
  'cornerRadius',
  'independentCorners',
  'topLeftRadius',
  'topRightRadius',
  'bottomRightRadius',
  'bottomLeftRadius',
  'cornerSmoothing',
  'horizontalConstraint',
  'verticalConstraint',
  'layoutPositioning',
  'layoutGrow',
  'layoutAlignSelf',
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'isMask',
  'maskType',
  'maskIsOutline'
] as const satisfies readonly (keyof SceneNode)[]

function hasRoundCorners(node: SceneNode): boolean {
  if (!node.independentCorners) return node.cornerRadius > 0
  const { topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius } = node
  return Math.max(topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius) > 0
}

export function createVectorizeActions(ctx: EditorContext) {
  /**
   * Puts a frame of the vectorized paths in an image's place and selects it, as one undo step.
   * Null, with the image left as it is, when there is nothing to draw.
   */
  function replaceNodeWithVectorFrame(
    nodeId: string,
    vectorized: SVGVectorizeResult
  ): string | null {
    const { graph } = ctx
    const image = graph.getNode(nodeId)
    const parent = image?.parentId ? graph.getNode(image.parentId) : undefined
    const index = parent?.childIds.indexOf(nodeId) ?? -1
    if (!image || !parent || index === -1) return null

    const placement = resolveVectorFramePlacement(image, vectorized.contentBounds)
    const frame = graph.createNode('FRAME', parent.id, {
      ...structuredClone(pick(image, KEPT_FIELDS)),
      ...pick(placement, ['x', 'y', 'width', 'height']),
      // The image was cut to its rounded corners, so the paths are too.
      clipsContent: image.clipsContent || hasRoundCorners(image),
      fills: []
    })
    graph.insertChildAt(frame.id, parent.id, index)
    createVectorFrameChildren(graph, frame.id, vectorized, placement)
    if (frame.childIds.length === 0) {
      graph.deleteNode(frame.id)
      return null
    }

    const snapshotOf = (id: string, selection: Iterable<string>) => ({
      id,
      layers: snapshotSubtree(graph, id),
      selection: [...selection]
    })
    type Snapshot = ReturnType<typeof snapshotOf>
    const before = snapshotOf(nodeId, ctx.state.selectedIds)
    const after = snapshotOf(frame.id, [frame.id])

    const replace = (shown: Snapshot, { id, layers, selection }: Snapshot) => {
      if (ctx.graph.getNode(shown.id)) ctx.graph.deleteNode(shown.id)
      const root = layers.get(id)
      if (root && !ctx.graph.getNode(id)) {
        restoreSubtree(ctx.graph, root, parent.id, layers)
        ctx.graph.insertChildAt(id, parent.id, index)
      }
      ctx.setSelectedIds(new Set(selection))
      ctx.requestRender()
    }
    ctx.undo.execute({
      label: 'Vectorize image',
      forward: () => replace(before, after),
      inverse: () => replace(after, before)
    })
    return frame.id
  }

  return { replaceNodeWithVectorFrame }
}
