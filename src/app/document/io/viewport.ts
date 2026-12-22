import type { Editor } from '@kalka/core/editor'

/** The canvas's size on screen, zero until it is measured. */
export interface ViewportSize {
  width: number
  height: number
}

/** The next frame, by when what changed so far is on screen, such as a loader. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

/**
 * Frames the top of the page's first top-level layer across the view, no closer than 100 %: a web
 * page opens on its first screen, readable, rather than shrunk whole until nothing in it reads.
 * A page shorter than the view fits whole.
 */
export function fitPageTop(
  editor: Pick<Editor, 'graph' | 'state' | 'zoomToBounds'>,
  view: ViewportSize
): void {
  const page = editor.graph.getChildren(editor.state.currentPageId).at(0)
  if (!page) return
  // As tall as the view shows at the width that fits it, so the width sets the zoom.
  const measured = view.width > 0 && view.height > 0
  const screen = measured ? (page.width * view.height) / view.width : page.height
  const { x, y, width, height } = page
  editor.zoomToBounds({ x, y, width, height: Math.min(height, screen) })
}
