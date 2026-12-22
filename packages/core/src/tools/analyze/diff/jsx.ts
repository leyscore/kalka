import { createTwoFilesPatch, FILE_HEADERS_ONLY } from 'diff'
import { union } from 'es-toolkit/array'

import { sceneNodeToJSX } from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

/** Ends a source with a line break, which keeps "No newline at end of file" out of a patch. */
const terminated = (source: string) => source && `${source}\n`

/** The unified diff `diff_jsx` answers with, or `null` for two equal sources. */
export function jsxPatch(
  fromName: string,
  toName: string,
  fromJSX: string,
  toJSX: string
): string | null {
  if (fromJSX === toJSX) return null
  const options = { context: 3, headerOptions: FILE_HEADERS_ONLY }
  const sources = [terminated(fromJSX), terminated(toJSX)] as const
  return createTwoFilesPatch(fromName, toName, ...sources, undefined, undefined, options)
}

export interface LayerJSXChange {
  id: string
  /** Its JSX in the earlier state; empty for a new layer. */
  before: string
  /** Its JSX in the later state; empty for a deleted layer. */
  after: string
  patch: string
}

/**
 * The top-level layers of a page that two states of one document export differently: those the
 * later state has, in its order, then the deleted ones. Layers pair up by ID.
 */
export function diffPageLayersJSX(
  before: SceneGraph,
  after: SceneGraph,
  pageId: string
): LayerJSXChange[] {
  const [now, was] = [after, before].map((graph) => graph.getNode(pageId)?.childIds ?? [])
  return union(now, was).flatMap((id) => {
    // A layer a state does not have exports as an empty source.
    const [old, current] = [before, after].map((graph) => sceneNodeToJSX(id, graph))
    const label = `${(after.getNode(id) ?? before.getNode(id))?.name ?? id} #${id}`
    const patch = jsxPatch(label, label, old, current)
    return patch === null ? [] : { id, before: old, after: current, patch }
  })
}
