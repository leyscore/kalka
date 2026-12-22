import { isEqual } from 'es-toolkit'
import { computed } from 'vue'

import { breakpointsOf, responsivePrimaryOf, type SceneNode } from '@kalka/scene-graph'

import { useEditorStore } from '@/app/editor/active-store'

export interface ResponsiveScreen {
  id: string
  name: string
  width: number
}

/** The artboard being designed at each of its widths: its own first, then its breakpoints. */
export function useResponsiveScreens() {
  const store = useEditorStore()

  /** The artboard the selection sits in, when there is one. */
  const selected = computed((): SceneNode | undefined => {
    void store.state.sceneVersion
    const { graph, state } = store
    const [id] = state.selectedIds
    if (!id || !graph.getNode(id)) return undefined
    return graph.closest(
      id,
      ({ parentId }) => parentId !== null && graph.getNode(parentId)?.type === 'CANVAS'
    )
  })

  /** The artboard the screens belong to: the selection's, or else the page's first. */
  const primary = computed((): SceneNode | undefined => {
    void store.state.sceneVersion
    const { graph, state } = store
    if (selected.value?.type === 'FRAME') return responsivePrimaryOf(graph, selected.value)
    return graph
      .getChildren(state.currentPageId)
      .find(({ type, responsiveSource }) => type === 'FRAME' && !responsiveSource)
  })

  /** Kept while unchanged, so an edit elsewhere in the scene does not render the switcher again. */
  const screens = computed((before?: ResponsiveScreen[]) => {
    void store.state.sceneVersion
    const root = primary.value
    if (!root) return before?.length === 0 ? before : []
    const next: ResponsiveScreen[] = [root, ...breakpoints(root)].map(({ id, name, width }) => ({
      id,
      name,
      width
    }))
    return isEqual(before, next) && before ? before : next
  })

  /** A breakpoint is as wide as it was made for, whatever its frame measures meanwhile. */
  function breakpoints(root: SceneNode): ResponsiveScreen[] {
    return breakpointsOf(store.graph, root.id).map(({ root: { id, name }, width }) => ({
      id,
      name,
      width
    }))
  }

  return { primary, screens, selectedId: computed(() => selected.value?.id) }
}
