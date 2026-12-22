import { createTwoFilesPatch, FILE_HEADERS_ONLY } from 'diff'
import { union } from 'es-toolkit/array'

import { sceneNodeToJSX } from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

/** Ends a source with a line break, which keeps "No newline at end of file" out of a patch. */
const terminated = (source: string) => source && `${source}\n`

/** Some JSX to compare, and the name a patch gives it. */
export interface NamedJSX {
  name: string
  jsx: string
}

const PATCH_OPTIONS = { context: 3, headerOptions: FILE_HEADERS_ONLY }

/** The unified diff that turns one source into the other, or `null` for two equal sources. */
export function jsxPatch(from: NamedJSX, to: NamedJSX): string | null {
  if (from.jsx === to.jsx) return null
  const [old, current] = [from, to].map(({ jsx }) => terminated(jsx))
  return createTwoFilesPatch(from.name, to.name, old, current, undefined, undefined, PATCH_OPTIONS)
}

export interface LayerJSXChange {
  id: string
  /** Its JSX in the earlier state; empty for a new layer. */
  before: string
  /** Its JSX in the later state; empty for a deleted layer. */
  after: string
  patch: string
}

/** What to compare: a document earlier and now. */
export interface GraphStates {
  before: SceneGraph
  after: SceneGraph
}

/**
 * The top-level layers of a page that the two states export differently: those the later state
 * has, in its order, then the deleted ones. Layers pair up by ID.
 */
export function diffPageLayersJSX(
  { before, after }: GraphStates,
  pageId: string
): LayerJSXChange[] {
  const layersOf = (graph: SceneGraph) => graph.getNode(pageId)?.childIds ?? []
  return union(layersOf(after), layersOf(before)).flatMap((id) => {
    const layerName = (after.getNode(id) ?? before.getNode(id))?.name ?? id
    const name = `${layerName} #${id}`
    // A layer a state does not have exports as an empty source.
    const [old, current] = [before, after].map((graph) => sceneNodeToJSX(id, graph))
    const patch = jsxPatch({ name, jsx: old }, { name, jsx: current })
    return patch === null ? [] : { id, before: old, after: current, patch }
  })
}
