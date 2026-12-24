import { isEqual, pick, sortBy } from 'es-toolkit'

import type { CSSDeclarations, SceneNode } from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'
import { createResizeSnapshot, type ResizeSnapshot } from '@kalka/scene-graph/resize'

import { assertNodeEditable } from '#core/editor/capabilities'
import { runMovedLayout } from '#core/editor/moved-layout'
import { recordWithGroupFit } from '#core/editor/structure/group-bounds'
import { textAutoResizeChanges } from '#core/editor/text/auto-resize'
import type { EditorContext } from '#core/editor/types'

import { recordCreated } from './created'
import { positionsOf, readLayers, recordStates, type LayerStates } from './layer-states'
import { placeInTree, putInTree, type TreePlace } from './place'

/** Where a moved layer was, or ends up; its CSS when the move recorded it. */
export interface MoveOriginal extends TreePlace {
  x: number
  y: number
  style?: CSSDeclarations
}

const boxAndStyle = ({ x, y, width, height, style }: SceneNode) => ({
  x,
  y,
  width,
  height,
  style: { ...style }
})

type Box = Rect & Partial<Pick<SceneNode, 'style'>>

/** A layer before a resize; more than its box when the resize redrew what it draws. */
type ResizeOriginal = Box & Partial<ResizeSnapshot>

/** Whether a resize recorded more than a box, so undoing it has to bring that back too. */
const hasGeometry = (original: ResizeOriginal) =>
  Object.keys(original).some((field) => !['x', 'y', 'width', 'height', 'style'].includes(field))

/**
 * Records what a gesture on the canvas, or typing in a panel, has already changed. Each takes the
 * layers as they were before it, reads what they have become, and pushes one undo step.
 */
export function createGestureCommits(ctx: EditorContext) {
  const assertEditable = (ids: Iterable<string>) => {
    for (const id of ids) assertNodeEditable(ctx.graph, id)
  }

  function commitMove(originals: Map<string, Vector>) {
    assertEditable(originals.keys())
    recordStates(ctx, 'Move', originals, positionsOf(ctx.graph, originals.keys()))
  }

  /** `style` is the layer's CSS before the move, which the move may have let give way. */
  function commitMoveWithReparent(originals: Map<string, MoveOriginal>) {
    assertEditable(originals.keys())
    const landed = readLayers(ctx.graph, originals.keys(), (layer): MoveOriginal => ({
      ...placeInTree(ctx, layer),
      x: layer.x,
      y: layer.y,
      style: { ...layer.style }
    }))
    const moveTo = (records: ReadonlyMap<string, MoveOriginal>) => () => {
      // Lowest first, so those below a layer are back when it takes its index.
      const fromBottom = sortBy(Array.from(records), [([, { index = 0 }]) => index])
      for (const [id, { parentId, index, style, ...position }] of fromBottom) {
        const stays = ctx.graph.getNode(id)?.parentId === parentId
        putInTree(ctx, id, { parentId, index })
        // A copy: the move's record may come from reactive state, which cannot be cloned.
        ctx.graph.updateNode(id, style ? { ...position, style: { ...style } } : position)
        if (stays) runMovedLayout(ctx, id)
        else ctx.runLayoutForNode(id)
      }
    }
    ctx.undo.push({ label: 'Move', forward: moveTo(landed), inverse: moveTo(originals) })
  }

  function commitDuplicateMove(ids: string[], selectedBefore: Set<string>) {
    recordCreated(ctx, 'Duplicate', ids, selectedBefore)
  }

  /** Records a resize of `id`, whose states come with those of the layers it resized inside it. */
  function recordResize(id: string, before: LayerStates, after: LayerStates) {
    const write = (states: LayerStates) => () => {
      assertEditable(states.keys())
      // Geometric replay: keep the raw Figma payload, as committing the resize does.
      ctx.graph.preserveSourceMetadataDuring(() => {
        for (const [layerId, fields] of states) ctx.graph.updateNode(layerId, fields)
      })
      ctx.runLayoutForNode(id)
    }
    ctx.undo.push({ label: 'Resize', forward: write(after), inverse: write(before) })
  }

  function commitResize(id: string, original: ResizeOriginal) {
    assertNodeEditable(ctx.graph, id)
    const layer = ctx.graph.getNode(id)
    if (!layer) return
    const resized = hasGeometry(original) ? createResizeSnapshot(layer) : boxAndStyle(layer)
    recordWithGroupFit(ctx, id, 'Resize', ['width', 'height'], () =>
      recordResize(id, new Map([[id, original]]), new Map([[id, resized]]))
    )
  }

  function commitGroupResize(id: string, box: Box, children: Map<string, ResizeSnapshot>) {
    assertEditable([id, ...children.keys()])
    const layer = ctx.graph.getNode(id)
    if (!layer) return
    const resized = readLayers(ctx.graph, children.keys(), createResizeSnapshot)
    recordResize(
      id,
      new Map<string, Box>([[id, box], ...children]),
      new Map<string, Box>([[id, boxAndStyle(layer)], ...resized])
    )
  }

  function commitRotation(id: string, original: number) {
    assertNodeEditable(ctx.graph, id)
    const layer = ctx.graph.getNode(id)
    if (!layer) return
    const turned = (rotation: number): LayerStates => new Map([[id, { rotation }]])
    const after = turned(layer.rotation)
    // A turned layer takes another box in its group.
    recordWithGroupFit(ctx, id, 'Rotate', ['rotation'], () =>
      recordStates(ctx, 'Rotate', turned(original), after)
    )
  }

  /** Records a change of any fields, unless they are back to what they were. */
  function commitNodeUpdate(id: string, previous: Partial<SceneNode>, label = 'Update') {
    assertNodeEditable(ctx.graph, id)
    const layer = ctx.graph.getNode(id)
    if (!layer) return
    // A text that sizes itself goes back to the size it had with the previous fields.
    const before = { ...previous, ...textAutoResizeChanges(layer, previous) }
    const after: Partial<SceneNode> = pick(layer, Object.keys(before) as (keyof SceneNode)[])
    if (isEqual(after, before)) return
    recordStates(ctx, label, new Map([[id, before]]), new Map([[id, after]]))
  }

  return {
    commitMove,
    commitMoveWithReparent,
    commitDuplicateMove,
    commitResize,
    commitGroupResize,
    commitRotation,
    commitNodeUpdate
  }
}
