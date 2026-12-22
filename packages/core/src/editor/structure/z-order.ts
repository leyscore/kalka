import { isEqual, partition } from 'es-toolkit'

import { assertNodeEditable } from '#core/editor/capabilities'
import type { EditorContext } from '#core/editor/types'

/** A parent's layers, bottom to top, with the selected ones moved. */
type Restack = (stack: readonly string[], selected: ReadonlySet<string>) => string[]

const sendToBack: Restack = (stack, selected) => partition(stack, (id) => selected.has(id)).flat()

const bringToFront: Restack = (stack, selected) =>
  partition(stack, (id) => !selected.has(id)).flat()

/** Each selected layer goes under the one below it; selected neighbours move together. */
const sendBackward: Restack = (stack, selected) => {
  const result: string[] = []
  for (const id of stack) {
    const below = result.at(-1)
    const passes = below !== undefined && selected.has(id) && !selected.has(below)
    result.splice(passes ? -1 : result.length, 0, id)
  }
  return result
}

const bringForward: Restack = (stack, selected) =>
  sendBackward(stack.toReversed(), selected).toReversed()

/** Figma's commands that move the selected layers up and down among their siblings. */
export function createZOrderActions(ctx: EditorContext) {
  function arrange(parentId: string, stack: readonly string[]) {
    for (const id of [parentId, ...stack]) assertNodeEditable(ctx.graph, id)
    stack.forEach((id, index) => {
      if (ctx.graph.getNode(parentId)?.childIds[index] !== id)
        ctx.graph.insertChildAt(id, parentId, index)
    })
    ctx.runLayoutForNode(parentId)
    ctx.requestRender()
  }

  const command = (label: string, restack: Restack) => () => {
    const selected = ctx.state.selectedIds
    const parents = new Set<string>()
    for (const id of selected) {
      assertNodeEditable(ctx.graph, id)
      const parentId = ctx.graph.getNode(id)?.parentId
      if (parentId) parents.add(parentId)
    }
    const moves = Array.from(parents).flatMap((parentId) => {
      const before = Array.from(ctx.graph.getNode(parentId)?.childIds ?? [])
      const after = restack(before, selected)
      return isEqual(before, after) ? [] : [{ parentId, before, after }]
    })
    if (moves.length === 0) return
    const show = (side: 'before' | 'after') => () => {
      for (const move of moves) arrange(move.parentId, move[side])
    }
    show('after')()
    ctx.undo.push({ label, forward: show('after'), inverse: show('before') })
  }

  return {
    bringForward: command('Bring forward', bringForward),
    sendBackward: command('Send backward', sendBackward),
    bringToFront: command('Bring to front', bringToFront),
    sendToBack: command('Send to back', sendToBack)
  }
}
