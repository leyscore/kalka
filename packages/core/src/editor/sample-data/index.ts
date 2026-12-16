import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { getNodeEditCapability } from '#core/editor/capabilities'
import { restoreSubtree, snapshotSubtree } from '#core/editor/history/subtree'
import type { createNodeActions } from '#core/editor/nodes'
import type { EditorContext } from '#core/editor/types'
import { replaceRangeInRuns } from '#core/text/style-runs'

import { planSampleFill, type SampleFillOptions, type SampleFillPlan } from './fill'
import {
  dataTarget,
  formatDataValue,
  itemFieldNodes,
  MAX_DATA_ROWS,
  type DataTable,
  type DataTarget
} from './records'

export { classifySampleText, type SampleKind } from './classify'
export {
  planSampleFill,
  type SampleFillOptions,
  type SampleFillPlan,
  type SampleScenario
} from './fill'
export {
  dataTarget,
  matchDataColumns,
  MAX_DATA_ROWS,
  parseDataTable,
  type DataField,
  type DataTable,
  type DataTarget
} from './records'

type NodeActions = ReturnType<typeof createNodeActions>

/**
 * Writes a plan into a graph no one edits, such as the copy a prototype presents: no undo, no
 * events beyond the graph's own.
 */
export function applySampleFill(graph: SceneGraph, plan: SampleFillPlan): void {
  for (const [id, text] of plan.texts) {
    const node = graph.getNode(id)
    if (node?.type !== 'TEXT') continue
    const styleRuns = replaceRangeInRuns(
      node.styleRuns,
      0,
      node.text.length,
      text.length,
      node.text.length
    )
    graph.updateNode(id, { text, styleRuns })
  }
  for (const id of plan.hidden) graph.updateNode(id, { visible: false })
}

/** "Fill with examples": believable content in the selected list, card or screen. */
export function createSampleDataActions(ctx: EditorContext, nodes: NodeActions) {
  /**
   * Fills the layers with examples in one undo step, and returns how many layers changed. Text
   * each character of which keeps the style of the first it replaces, as find and replace does.
   */
  function fillWithExamples(ids: readonly string[], options: SampleFillOptions = {}): number {
    const plan = planSampleFill(ctx.graph, ids, options)
    let changed = 0
    ctx.undo.runBatch('Fill with examples', () => {
      for (const [id, text] of plan.texts) {
        const node = ctx.graph.getNode(id)
        if (node?.type !== 'TEXT' || !getNodeEditCapability(ctx.graph, id).editable) continue
        const styleRuns = replaceRangeInRuns(
          node.styleRuns,
          0,
          node.text.length,
          text.length,
          node.text.length
        )
        nodes.updateNodeWithUndo(id, { text, styleRuns }, 'Fill with examples')
        changed++
      }
      for (const id of plan.hidden) {
        if (!getNodeEditCapability(ctx.graph, id).editable) continue
        nodes.updateNodeWithUndo(id, { visible: false }, 'Fill with examples')
        changed++
      }
    })
    if (changed > 0) ctx.requestRender()
    return changed
  }

  /** Where the next copy of the last item goes when its parent does not lay items out. */
  function nextItemPosition(items: readonly SceneNode[], count: number) {
    const last = items.at(-1)
    const before = items.at(-2)
    if (!last) return { x: 0, y: 0 }
    const step = before
      ? { x: last.x - before.x, y: last.y - before.y }
      : { x: 0, y: last.height + 16 }
    return { x: last.x + step.x * count, y: last.y + step.y * count }
  }

  /** Copies of the last item until there is one for each row, in one undoable step. */
  function addItems(target: DataTarget, count: number): string[] {
    const items = target.items.flatMap((id) => ctx.graph.getNode(id) ?? [])
    const last = items.at(-1)
    if (!last || !target.parentId || count <= 0) return []
    const parentId = target.parentId
    const created: string[] = []
    for (let index = 1; index <= count; index++) {
      const copy = ctx.graph.cloneTree(last.id, parentId, {
        name: last.name,
        ...nextItemPosition(items, index)
      })
      if (copy) created.push(copy.id)
    }
    const snapshots = new Map<string, SceneNode>()
    for (const id of created)
      for (const [nodeId, snapshot] of snapshotSubtree(ctx.graph, id))
        snapshots.set(nodeId, snapshot)
    ctx.undo.push({
      label: 'Fill with data',
      forward: () => {
        for (const id of created) {
          const snapshot = snapshots.get(id)
          if (ctx.graph.getNode(id) || !snapshot) continue
          restoreSubtree(ctx.graph, snapshot, parentId, snapshots)
        }
        ctx.runLayoutForNode(parentId)
      },
      inverse: () => {
        for (const id of created.toReversed()) ctx.graph.deleteNode(id)
        ctx.runLayoutForNode(parentId)
      }
    })
    ctx.runLayoutForNode(parentId)
    return created
  }

  function writeText(id: string, text: string, label: string): boolean {
    const node = ctx.graph.getNode(id)
    if (node?.type !== 'TEXT' || node.text === text) return false
    if (!getNodeEditCapability(ctx.graph, id).editable) return false
    const styleRuns = replaceRangeInRuns(
      node.styleRuns,
      0,
      node.text.length,
      text.length,
      node.text.length
    )
    nodes.updateNodeWithUndo(id, { text, styleRuns }, label)
    return true
  }

  /**
   * Fills the selected list, card or screen with rows of someone's own data, a row per item:
   * items are added for rows past the last one and hidden for rows that are missing. `columns`
   * names the column each field of the first item shows; a field without one keeps its text.
   * Returns how many layers changed.
   */
  function fillWithData(
    ids: readonly string[],
    table: DataTable,
    columns: ReadonlyMap<string, string | null>,
    options: { locale?: string } = {}
  ): number {
    const target = dataTarget(ctx.graph, ids)
    if (!target) return 0
    const rows = table.rows.slice(0, MAX_DATA_ROWS)
    const label = 'Fill with data'
    let changed = 0
    ctx.undo.runBatch(label, () => {
      const added = target.parentId ? addItems(target, rows.length - target.items.length) : []
      const items = [...target.items, ...added]
      changed += added.length
      items.forEach((itemId, index) => {
        const row = rows.at(index)
        if (!row) {
          if (index === 0 || !getNodeEditCapability(ctx.graph, itemId).editable) return
          nodes.updateNodeWithUndo(itemId, { visible: false }, label)
          changed++
          return
        }
        itemFieldNodes(ctx.graph, itemId, target).forEach((nodeId, fieldIndex) => {
          const field = target.fields.at(fieldIndex)
          const column = field ? columns.get(field.nodeId) : null
          if (!nodeId || !field || !column) return
          const value = formatDataValue(row[column] ?? '', field, options.locale)
          if (writeText(nodeId, value, label)) changed++
        })
      })
    })
    if (changed > 0) ctx.requestRender()
    return changed
  }

  return { fillWithExamples, fillWithData }
}
