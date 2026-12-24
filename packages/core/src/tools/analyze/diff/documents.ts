import type { SceneGraph } from '@kalka/scene-graph'

import type { TreeArgs } from '#core/rpc'

import { treeEdits } from './edits'
import { printPatch } from './patch'

/** `page` names the one page to compare; `depth` is how far below it to look, all the way if unset. */
export type DocumentDiffOptions = TreeArgs

export interface PageDiff {
  name: string
  status: 'added' | 'removed' | 'changed' | 'unchanged'
  /** The page's patch, on a changed page. */
  diff: string | null
}

export interface DocumentDiff {
  pages: PageDiff[]
  /** The patches of every changed page in one, or `null` when there is none. */
  diff: string | null
  /** Whether anything differs; a page only one side has counts. */
  changed: boolean
}

function pageIdsByName(graph: SceneGraph): Map<string, string> {
  const ids = new Map<string, string>()
  for (const { id, name } of graph.getPages()) ids.set(name, id)
  return ids
}

/**
 * Compares two documents whose IDs need not agree, such as two files or two versions of one:
 * pages pair up by name, and the layers in them by name path. The patches turn `before` into
 * `after`, except that a patch cannot add or remove a page, so such a page has a status only.
 */
export function diffDocuments(
  before: SceneGraph,
  after: SceneGraph,
  options: DocumentDiffOptions = {}
): DocumentDiff {
  const { page: only, depth } = options
  const [oldPages, newPages] = [pageIdsByName(before), pageIdsByName(after)]
  const pages: PageDiff[] = []
  for (const name of new Set([...oldPages.keys(), ...newPages.keys()])) {
    if (only !== undefined && name !== only) continue
    const [oldId, newId] = [oldPages.get(name), newPages.get(name)]
    if (oldId === undefined || newId === undefined) {
      pages.push({ name, status: oldId === undefined ? 'added' : 'removed', diff: null })
      continue
    }
    const roots = [
      { graph: before, id: oldId },
      { graph: after, id: newId }
    ] as const
    const diff = printPatch(treeEdits(...roots, { match: 'path', depth })) || null
    pages.push({ name, status: diff ? 'changed' : 'unchanged', diff })
  }
  const patches = pages.flatMap(({ diff }) => diff ?? [])
  return {
    pages,
    diff: patches.join('\n') || null,
    changed: pages.some(({ status }) => status !== 'unchanged')
  }
}
