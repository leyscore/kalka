import type { CarriedLayers, Editor, EditorState } from '@kalka/core/editor'
import type { ViewportTransform } from '@kalka/core/geometry'

/** What a drag carries on the page a view shows; another pane on it shows the active one's drag. */
export function carriedOn({ currentPageId }: EditorState, { state }: Editor): CarriedLayers | null {
  return currentPageId === state.currentPageId ? state.carried : null
}

/**
 * The view the layers of a page are drawn from: while a drag carries the whole page, moving all of
 * them is moving the view under them. Rulers, guides and pointers keep the pane's own view.
 */
export function carriedView(view: EditorState, editor: Editor): ViewportTransform {
  const { panX, panY, zoom } = view
  const { dx, dy } = carriedOn(view, editor) ?? { dx: 0, dy: 0 }
  return { panX: panX + dx * zoom, panY: panY + dy * zoom, zoom }
}

/** Where overlays find a page's layers: those a drag carries, and the locked ones it leaves. */
export function layersSeen(view: EditorState, editor: Editor) {
  const { panX, panY, zoom } = view
  const ids = carriedOn(view, editor)?.held
  return {
    view: carriedView(view, editor),
    held: ids && { ids, view: { panX, panY, zoom } }
  }
}
