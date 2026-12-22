import { sortBy } from 'es-toolkit/array'

import type { SceneGraph } from '@kalka/scene-graph'

import {
  gatherIssues,
  isProblem,
  mildness,
  type DesignIssue,
  type DesignIssueSeverity
} from './issue'

/** How a layer is marked in the Layers panel. */
export interface LayerIssueMark {
  severity: DesignIssueSeverity
  /** Problems on the layer itself. */
  count: number
  /** False when the problems are only on layers inside it. */
  own: boolean
}

/**
 * Marks the layers that have problems, and those that contain them, the way a code editor marks
 * a file and its folders. A layer with problems of its own shows those, whatever it contains.
 */
export function layerIssueMarks(
  issues: readonly DesignIssue[],
  graph: SceneGraph
): Map<string, LayerIssueMark> {
  const worstFirst = gatherIssues(sortBy(issues.filter(isProblem), [mildness]), 'nodeId')
  const marks = new Map<string, LayerIssueMark>()
  for (const [layerId, found] of worstFirst) {
    marks.set(layerId, { severity: found[0].severity, count: found.length, own: true })
  }
  for (const [layerId, [{ severity }]] of worstFirst) {
    const parentId = graph.getNode(layerId)?.parentId
    if (!parentId) continue
    // A container marked before has a problem at least as bad, and so do those around it.
    graph.closest(parentId, ({ id, type }) => {
      if (type === 'CANVAS') return true
      const mark = marks.get(id)
      if (!mark) marks.set(id, { severity, count: 0, own: false })
      return mark?.own === false
    })
  }
  return marks
}
