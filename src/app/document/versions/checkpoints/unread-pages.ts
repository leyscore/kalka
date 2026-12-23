import { isFigPagePending, populateFigPage } from '@kalka/core/io/formats/fig'
import type { SceneGraph } from '@kalka/scene-graph'

/**
 * The pages of each version still in the `.fig` when it was kept, for as long as the document
 * stays open. Those still there when it is restored have not changed, and need not be loaded.
 */
const unreadPages = new WeakMap<SceneGraph, Map<string, ReadonlySet<string>>>()

/** The pages of a document that nobody has opened yet, and that are only in its file. */
export function pagesInFile(graph: SceneGraph): ReadonlySet<string> {
  const pages = graph.getPages().map(({ id }) => id)
  return new Set(pages.filter((id) => isFigPagePending(graph, id)))
}

/** Remembers which pages were only in the file when a version was kept. */
export function rememberUnread(
  graph: SceneGraph,
  versionId: string,
  pages: ReadonlySet<string>
): void {
  const versions = unreadPages.get(graph) ?? new Map<string, ReadonlySet<string>>()
  unreadPages.set(graph, versions.set(versionId, pages))
}

/** Undefined for a version kept before the document was opened. */
export const unreadIn = (graph: SceneGraph, versionId: string) =>
  unreadPages.get(graph)?.get(versionId)

/**
 * Loads the pages a version and the document it is compared with may differ in. Left in their
 * files are those nobody opened in either since the version was kept.
 */
export function loadPagesToCompare(
  graph: SceneGraph,
  version: SceneGraph,
  unread: ReadonlySet<string> = new Set()
): void {
  for (const { id } of version.getPages()) {
    if (unread.has(id) && isFigPagePending(graph, id) && isFigPagePending(version, id)) continue
    populateFigPage(version, id)
    populateFigPage(graph, id)
  }
}
