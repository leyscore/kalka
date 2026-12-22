import { computed, ref, shallowRef, watch } from 'vue'

import { createLibraryUpdatePreview, type LibraryUpdatePreview } from '@kalka/core/library'

import type { EditorStore } from '@/app/editor/session'
import { closeLibraryReview, libraryReviewRequest, type LibraryService } from '@/app/libraries'
import { pageIdOf } from '@/app/libraries/updates'
import { reportLibraryError } from '@/components/libraries/useLibraryManager'

/** Remembers what the canvas shows, and returns the way back to it. */
function rememberView(editor: EditorStore): () => Promise<void> {
  const { currentPageId, selectedIds, panX, panY, zoom } = editor.state
  const selection = [...selectedIds]
  return async () => {
    if (editor.state.currentPageId !== currentPageId) await editor.switchPage(currentPageId)
    editor.select(selection)
    Object.assign(editor.state, { panX, panY, zoom })
    editor.requestRepaint()
  }
}

/**
 * Goes through the instances under review, showing each on the canvas next to what it would
 * become. Closing without updating puts the canvas back where it was.
 */
export function useLibraryReview(editor: EditorStore, service: LibraryService) {
  const request = libraryReviewRequest
  const open = computed({
    get: () => request.value !== null,
    set: (isOpen) => {
      if (!isOpen) closeLibraryReview()
    }
  })
  const position = ref(0)
  const preview = shallowRef<LibraryUpdatePreview | null>(null)
  const loading = ref(false)
  const applying = ref(false)
  const total = computed(() => request.value?.instanceIds.length ?? 0)
  const instanceId = computed(() => request.value?.instanceIds[position.value])
  const assetName = computed(() => {
    const updated = preview.value?.graph.getNode(preview.value.shown.updated)
    return updated?.name ?? null
  })

  async function showOnCanvas(id: string): Promise<void> {
    const pageId = pageIdOf(editor.graph, id)
    if (pageId && pageId !== editor.state.currentPageId) await editor.switchPage(pageId)
    editor.select([id])
    editor.zoomToSelection()
  }

  let loads = 0
  async function load(libraryId: string, id: string): Promise<void> {
    const started = ++loads
    // Someone may have closed the window or gone to the next instance meanwhile.
    const isCurrent = () => started === loads && instanceId.value === id
    loading.value = true
    try {
      const latest = await service.getRevision(libraryId)
      if (!isCurrent()) return
      preview.value = createLibraryUpdatePreview(editor.graph, id, latest)
      await showOnCanvas(id)
    } catch (cause) {
      if (isCurrent()) reportLibraryError(cause)
    } finally {
      if (started === loads) loading.value = false
    }
  }

  let goBack: (() => Promise<void>) | null = null
  watch(
    request,
    (review) => {
      if (!review) {
        void goBack?.()
        goBack = null
        return
      }
      goBack = rememberView(editor)
      preview.value = null
      position.value = Math.max(0, review.instanceIds.indexOf(review.initialInstanceId))
    },
    // The window is mounted when its first review opens, already open.
    { immediate: true }
  )
  watch(
    [request, instanceId],
    ([review, id]) => {
      if (review && id) void load(review.libraryId, id)
    },
    { immediate: true }
  )

  /** Updates, then closes and leaves the canvas on what was updated. */
  async function update(action: () => Promise<void>): Promise<void> {
    if (applying.value) return
    applying.value = true
    try {
      await action()
      goBack = null
      closeLibraryReview()
    } catch (cause) {
      reportLibraryError(cause)
    } finally {
      applying.value = false
    }
  }

  const updateOne = () =>
    update(async () => {
      if (instanceId.value) await service.applyInstanceUpdate(editor, instanceId.value)
    })
  const updateAll = () =>
    update(async () => {
      if (!request.value) return
      const name = assetName.value ?? request.value.assetKey
      await service.applyUpdateGroups(editor, [request.value], `Update all ${name} instances`)
    })

  return {
    request,
    open,
    position,
    total,
    preview,
    assetName,
    loading,
    applying,
    updateOne,
    updateAll
  }
}
