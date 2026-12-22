import { handoffThreadsOn, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { prepareSlotEdits } from '#core/editor/components/slots'
import { recordCreated } from '#core/editor/history/created'
import { nextNumberedName } from '#core/editor/structure/rename'
import { outermost } from '#core/editor/structure/selection'
import type { EditorContext } from '#core/editor/types'

import { pairCopiedTree, pasteLayerHandoff } from './handoff'

/**
 * A copy of the layer under `parentId`, keeping its name as Figma does. A main component outside a
 * component set duplicates as an instance of itself.
 */
export function duplicateNode(
  { graph }: Pick<EditorContext, 'graph'>,
  { id, type, name }: SceneNode,
  parentId: string,
  position: Vector
): SceneNode | null {
  const asInstance = type === 'COMPONENT' && graph.getNode(parentId)?.type !== 'COMPONENT_SET'
  const fields = { name, ...position }
  return asInstance
    ? graph.createInstance(id, parentId, fields)
    : graph.cloneTree(id, parentId, fields)
}

/**
 * The name Figma's Rename duplicated layers gives a copy: the next number after the highest one
 * the page has for the name, so Rectangle 1 is followed by Rectangle 2.
 */
export function duplicateName(graph: SceneGraph, parentId: string, name: string): string {
  const base = name.replace(/ \d+$/, '')
  const next = nextNumberedName(graph, parentId, base)
  // The original without a number counts as the first.
  return name === base && next === `${base} 1` ? `${base} 2` : next
}

/** A copy the last duplicate made: of what, and where it was put. */
interface Duplicate {
  sourceId: string
  copyId: string
  parentId: string
  at: Vector
}

/** Whether two offsets are the same but for rounding, which turned layers bring in. */
const isSameOffset = (one: Vector, other: Vector): boolean =>
  Math.max(Math.abs(one.x - other.x), Math.abs(one.y - other.y)) < 0.001

/** `besideOffset` is how far right of layers their duplicates go. */
export function createDuplicateActions(
  ctx: EditorContext,
  besideOffset: (originals: readonly SceneNode[]) => number
) {
  let last: Duplicate[] = []
  /** Whether the last duplicate repeated an offset, which the next one goes on repeating. */
  let repeating = false

  /**
   * Figma's next duplicate of the copies just made repeats how far they were moved from their
   * originals, so Cmd+D, a move and Cmd+D again and again make an evenly spaced row. Null when
   * `originals` are not exactly those copies, or did not all move alike.
   */
  function offsetToRepeat(originals: readonly SceneNode[]): Vector | null {
    if (originals.length !== last.length) return null
    const chosen = new Map(originals.map((layer) => [layer.id, layer]))
    let moved = repeating
    const offsets: Vector[] = []
    for (const { sourceId, copyId, parentId, at } of last) {
      const copy = chosen.get(copyId)
      const source = ctx.graph.getNode(sourceId)
      if (copy?.parentId !== parentId || source?.parentId !== parentId) return null
      offsets.push({ x: copy.x - source.x, y: copy.y - source.y })
      moved ||= copy.x !== at.x || copy.y !== at.y
    }
    const offset = offsets.at(-1)
    const alike = offset && offsets.every((other) => isSameOffset(offset, other))
    return moved && alike ? offset : null
  }

  function duplicate(selected: readonly SceneNode[]) {
    const originals = outermost(selected)
    const parentOf = (layer: SceneNode) => layer.parentId ?? ctx.state.currentPageId
    if (!prepareSlotEdits(ctx, originals.map(parentOf))) return

    const repeated = offsetToRepeat(originals)
    const offset = repeated ?? { x: besideOffset(originals), y: 0 }
    const made: Duplicate[] = []
    /** Every layer copied, with its copy. */
    const copies = new Map<string, string>()
    for (const original of originals) {
      const parentId = parentOf(original)
      const position = { x: original.x + offset.x, y: original.y + offset.y }
      const copy = duplicateNode(ctx, original, parentId, position)
      if (!copy) continue
      if (ctx.state.renameDuplicates) {
        const name = duplicateName(ctx.graph, parentId, original.name)
        ctx.graph.updateNode(copy.id, { name })
      }
      pairCopiedTree(ctx.graph, original.id, copy.id, copies)
      const at = { x: copy.x, y: copy.y }
      made.push({ sourceId: original.id, copyId: copy.id, parentId, at })
    }
    last = made
    repeating = repeated !== null
    if (made.length === 0) return

    const ids = made.map(({ copyId }) => copyId)
    const selectedBefore = new Set(ctx.state.selectedIds)
    ctx.setSelectedIds(new Set(ids))
    recordCreated(ctx, 'Duplicate', ids, selectedBefore)
    pasteLayerHandoff(ctx.graph, ctx.undo, handoffThreadsOn(ctx.graph, copies.keys()), copies)
  }

  return {
    duplicateNode: (layer: SceneNode, parentId: string, position: Vector) =>
      duplicateNode(ctx, layer, parentId, position),
    /** Duplicates layers as one undo step, with any slot it claims, and selects the copies. */
    duplicateSelected: (selected: readonly SceneNode[]) =>
      ctx.undo.runBatch('Duplicate', () => duplicate(selected))
  }
}
