import { keepsWrittenHTML, readingWritten, type SceneGraph } from '@kalka/scene-graph'

import { createWrittenCodeJournal } from '#core/editor/history/written/code'

/**
 * Makes `change` to the layers of a copy no one edits, and writes it into the code of the pages
 * they were written as, as an edit would: a prototype plays such a page from its code.
 */
export function changingWritten(graph: SceneGraph, change: () => void): void {
  if (!keepsWrittenHTML()) {
    change()
    return
  }
  const journal = createWrittenCodeJournal()
  const stop = journal.follow(graph)
  try {
    change()
    journal.flush()
  } finally {
    stop()
  }
}

const DARK_CSS = /prefers-color-scheme\s*:\s*dark|light-dark\(/i

/** Whether a page of the document was written with colors of its own for the dark. */
export function hasWrittenDark(graph: SceneGraph): boolean {
  return (
    keepsWrittenHTML() &&
    graph
      .getPages()
      .some(({ id }) =>
        graph.getChildren(id).some(({ written }) => written && DARK_CSS.test(written.html))
      )
  )
}

/**
 * Shows a page in a window `width` wide, which its own code answers to; false for a screen that
 * has none, whose layers are to be narrowed.
 */
export function narrowWritten(
  graph: SceneGraph,
  screenId: string,
  size: { width: number; height: number }
): boolean {
  const screen = graph.getNode(screenId)
  if (!screen?.written || !keepsWrittenHTML()) return false
  if (screen.width > size.width) readingWritten(graph, () => graph.updateNode(screenId, size))
  return true
}
