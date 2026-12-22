import type { Editor } from '@kalka/core/editor'

type DemoViewportEditor = Pick<Editor, 'onEditorEvent' | 'zoomToBounds' | 'graph' | 'state'>

/** Width-to-height ratio of the first screen a visitor lands on. */
const FIRST_SCREEN_RATIO = 16 / 10

/**
 * Frames the first screen of the page's first frame, the way a visitor lands on the page, instead
 * of shrinking a long page until nothing in it reads.
 */
export function fitDemoFirstScreen(
  editor: Pick<DemoViewportEditor, 'zoomToBounds' | 'graph' | 'state'>
) {
  const frame = editor.graph.getChildren(editor.state.currentPageId).at(0)
  if (!frame) return
  const height = Math.min(frame.height, frame.width / FIRST_SCREEN_RATIO)
  editor.zoomToBounds(frame.x, frame.y, frame.x + frame.width, frame.y + height)
}

/**
 * Frames a demo page once, on its first screen unless `fit` frames it another way, then preserves
 * the user's own viewport on return visits.
 */
export function fitDemoPagesOnFirstVisit(
  store: DemoViewportEditor,
  pageIds: string[],
  fit: () => void = () => fitDemoFirstScreen(store)
) {
  const unvisited = new Set(pageIds)
  const stops = [
    store.onEditorEvent('graph:replaced', stop),
    store.onEditorEvent('page:changed', (visited) => {
      if (unvisited.delete(visited)) fit()
      if (unvisited.size === 0) stop()
    })
  ]
  function stop() {
    for (const unsubscribe of stops) unsubscribe()
  }
  return stop
}
