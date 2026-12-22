import { useObjectUrl } from '@vueuse/core'
import { computed, onActivated, onDeactivated, onScopeDispose, ref, shallowRef, watch } from 'vue'

import { useRetainedActivity } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'

/** Wide enough for the panel on a dense screen; a small layer is drawn at twice its size at most. */
const PREVIEW_WIDTH = 480
const MAX_SCALE = 2

/**
 * A picture of the selection, or of the page when nothing is selected, redrawn with every change
 * while it shows. A hidden preview follows nothing, so it costs an edit no work.
 */
export function useExportPreview() {
  const store = useEditorStore()
  const retained = useRetainedActivity()
  const shown = ref(false)
  const picture = shallowRef<Blob | null>(null)
  /** Numbers the drawings, so that one finished late does not replace a newer one. */
  let latest = 0

  const subject = computed(() => {
    if (!shown.value) return null
    const { state } = store
    return [state.sceneVersion, state.currentPageId, ...[...state.selectedIds].sort()].join(',')
  })

  function clear() {
    latest += 1
    picture.value = null
  }

  async function draw() {
    if (!shown.value || retained?.value === false) return clear()
    const { state } = store
    const ids =
      state.selectedIds.size > 0
        ? [...state.selectedIds]
        : store.graph.getChildren(state.currentPageId).map(({ id }) => id)
    if (ids.length === 0) return clear()

    const drawing = ++latest
    const width = Math.max(...ids.map((id) => store.getNode(id)?.width ?? 0))
    const scale = width > 0 ? Math.min(PREVIEW_WIDTH / width, MAX_SCALE) : 1
    const png = await store.renderExportImage(ids, scale, 'PNG')
    if (drawing === latest) picture.value = png && new Blob([png.slice()], { type: 'image/png' })
  }

  watch(subject, draw, { flush: 'post' })
  onActivated(draw)
  onDeactivated(clear)
  onScopeDispose(clear)

  return { shown, url: useObjectUrl(picture) }
}
