import { computed, ref, shallowReactive, shallowRef } from 'vue'

import {
  copyEditorViewState,
  createDefaultEditorViewState,
  pickEditorViewState,
  type EditorState,
  type EditorViewState
} from '@kalka/core/editor'

import {
  closePane,
  panesIn,
  resizeSplit,
  splitPane,
  type CanvasSplitNode,
  type SplitDirection
} from './split'

export type { CanvasSplitNode } from './split'

/** How many canvases one window shows at most. */
const MAX_PANES = 4

/** Another canvas on the same spot, with nothing selected and nothing going on in it. */
function viewOfSameSpot(view: EditorViewState): EditorViewState {
  const { currentPageId, pageColor, panX, panY, zoom, enteredContainerId, renderVersion } = view
  return {
    ...createDefaultEditorViewState(currentPageId),
    pageColor: { ...pageColor },
    panX,
    panY,
    zoom,
    enteredContainerId,
    renderVersion
  }
}

/**
 * The canvases of a split view. Each looks at the document in its own way: its page, its zoom, its
 * selection. The editor's state is the view of the active one, and the others' are kept here.
 */
export function createCanvasPanes(state: EditorState) {
  let panesMade = 1
  let splitsMade = 0
  const firstPane = 'pane-1'
  const layout = shallowRef<CanvasSplitNode>({ type: 'pane', paneId: firstPane })
  const active = ref(firstPane)
  const kept = shallowReactive(new Map<string, EditorViewState>())
  const count = computed(() => panesIn(layout.value).length)

  const isOpen = (paneId: string) => paneId === active.value || kept.has(paneId)

  /** Hands the editor over to a pane whose view is kept. */
  function show(paneId: string): boolean {
    const view = kept.get(paneId)
    if (!view) return false
    kept.delete(paneId)
    Object.assign(state, view)
    active.value = paneId
    state.renderVersion++
    return true
  }

  function activate(paneId: string): boolean {
    if (paneId === active.value) return true
    if (!kept.has(paneId)) return false
    kept.set(active.value, shallowReactive(pickEditorViewState(state)))
    return show(paneId)
  }

  return {
    splitTree: layout,
    activePaneId: active,
    visiblePaneCount: count,
    canSplitPane: computed(() => count.value < MAX_PANES),

    /** The editor's state as this pane sees it. */
    getPaneRenderState(paneId: string): EditorState {
      const view = paneId === active.value ? undefined : kept.get(paneId)
      return view ? { ...state, ...view } : state
    },
    setActivePane: activate,

    /** Splits a pane in two and moves to the new one, whose ID it returns if there is room. */
    splitPane(paneId: string, direction: SplitDirection): string | null {
      if (!isOpen(paneId) || count.value >= MAX_PANES) return null
      const added = `pane-${++panesMade}`
      const splitId = `split-${++splitsMade}`
      const source = kept.get(paneId) ?? copyEditorViewState(pickEditorViewState(state))
      kept.set(added, shallowReactive(viewOfSameSpot(source)))
      layout.value = splitPane(layout.value, paneId, { splitId, paneId: added, direction })
      activate(added)
      return added
    },

    /** Closes a pane, except the last one. The first one left takes over from the active one. */
    closePane(paneId: string): boolean {
      const rest = isOpen(paneId) ? closePane(layout.value, paneId) : null
      if (!rest) return false
      if (paneId === active.value) show(panesIn(rest)[0])
      kept.delete(paneId)
      layout.value = rest
      return true
    },

    setSplitSizes(splitId: string, shares: readonly number[]): void {
      layout.value = resizeSplit(layout.value, splitId, shares)
    }
  }
}
