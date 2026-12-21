import * as v from 'valibot'

import { sceneNodeToJSX } from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

import { findPageId } from '#core/io/subgraph'
import { defineTool } from '#core/tools/schema'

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
    'Patch of what this run changed: a node, or the whole current page, compared with its page before the run first edited it. Same format as diff_create, matching nodes by ID, so diff_apply can replay it on the starting state. Use it before reporting to confirm that only the intended layers changed.',
  // Only an AI chat run records the state it started from.
  exposure: { mcp: false, webmcp: false },
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    id: v.optional(v.pipe(v.string(), v.description('Node to compare (default: the current page)')))
  }),
  execute: ({ changeBaseline, currentPage, graph }, { id }) => {
    if (!changeBaseline) return { error: 'diff_changes is available only in an AI chat run' }
    // A layer is compared with its own page's start; a removed one is looked up on this page.
    const pageId = (id ? findPageId(graph, id) : undefined) ?? currentPage.id
    const start = changeBaseline(pageId)
    if (!start) return { diff: null, message: 'This run has not changed that page' }
    const states = { start, now: graph }
    if (!id || id === pageId) return patchResult(editsUnder(states, pageId))
    if (!start.hasNode(id) && !graph.hasNode(id)) return { error: `Node "${id}" not found` }
    return patchResult(editsToLayer(states, id, pageId))
  }
})
