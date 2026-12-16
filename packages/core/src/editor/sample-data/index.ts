import type { SceneGraph } from '@kalka/scene-graph'

import { getNodeEditCapability } from '#core/editor/capabilities'
import type { createNodeActions } from '#core/editor/nodes'
import type { EditorContext } from '#core/editor/types'
import { replaceRangeInRuns } from '#core/text/style-runs'

import { planSampleFill, type SampleFillOptions, type SampleFillPlan } from './fill'

export { classifySampleText, type SampleKind } from './classify'
export {
  planSampleFill,
  type SampleFillOptions,
  type SampleFillPlan,
  type SampleScenario
} from './fill'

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

  return { fillWithExamples }
}
