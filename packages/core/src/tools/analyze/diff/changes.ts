import * as v from 'valibot'

import { sceneNodeToJSX } from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

import { findPageId } from '#core/io/subgraph'
import { text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

import { treeEdits, type TreeEdit } from './edits'
import { patchResult } from './result'

/** The two states of the document a run's changes lie between. */
interface RunStates {
  start: SceneGraph
  now: SceneGraph
}

function editsUnder({ start, now }: RunStates, id: string): TreeEdit[] {
  return treeEdits({ graph: start, id }, { graph: now, id }, { match: 'id' })
}

/**
 * Edits to one layer. One the run added or removed is in one state only, so the edits come from
 * its parent, or the page when the parent is in one state only too, and only its own are kept.
 */
function editsToLayer(states: RunStates, id: string, pageId: string): TreeEdit[] {
  const { start, now } = states
  if (start.hasNode(id) && now.hasNode(id)) return editsUnder(states, id)
  const parentId = (now.getNode(id) ?? start.getNode(id))?.parentId
  const shared = parentId && start.hasNode(parentId) && now.hasNode(parentId)
  const jsx = now.hasNode(id) ? sceneNodeToJSX(id, now) : undefined
  return editsUnder(states, shared ? parentId : pageId).filter((edit) =>
    edit.kind === 'add' ? jsx !== undefined && edit.jsx.includes(jsx) : edit.id === id
  )
}

export const diffChanges = defineTool({
  name: 'diff_changes',
  description:
    'Show what you have changed since this run began, on the current page or in one layer. Check it before you report, to be sure that nothing else moved. The answer is a patch like the one from diff_create, with layers matched by ID; diff_apply replays it on the state the run started from.',
  execution: RUN.read,
  // Elsewhere there is no starting point to compare with.
  exposure: { mcp: false, webmcp: false },
  input: v.strictObject({
    id: v.optional(text('Look at this layer only (default: the current page)'))
  }),
  execute: ({ changeBaseline, currentPage, graph }, { id }) => {
    if (!changeBaseline) return { error: 'diff_changes is available only in an AI chat run' }
    // Its page as it was tells what changed. A layer that is gone is searched on the current page.
    const pageId = (id ? findPageId(graph, id) : undefined) ?? currentPage.id
    const start = changeBaseline(pageId)
    if (!start) return { diff: null, message: 'This run has not changed that page' }
    const states = { start, now: graph }
    if (!id || id === pageId) return patchResult(editsUnder(states, pageId))
    if (!start.hasNode(id) && !graph.hasNode(id)) return { error: `Node "${id}" not found` }
    return patchResult(editsToLayer(states, id, pageId))
  }
})
