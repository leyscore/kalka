import { ref, type Ref } from 'vue'

import { libraryAssetForComponent } from '@kalka/core/library'
import type { SceneNode } from '@kalka/scene-graph'
import { useSceneComputed } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/session'
import { notificationMessages } from '@/app/i18n/notifications'
import type { LibraryService } from '@/app/libraries'
import { toast } from '@/app/shell/ui'

/** Whether the library an instance comes from has a newer version, and the update to it. */
export function useInstanceUpdate(
  node: Ref<SceneNode | null | undefined>,
  editor: EditorStore,
  service: LibraryService
) {
  const updating = ref(false)

  const available = useSceneComputed(() => {
    const instance = node.value
    if (instance?.type !== 'INSTANCE' || !instance.componentId) return false
    const used = libraryAssetForComponent(editor.graph, instance.componentId)
    const library = service.summaries.value.find(({ libraryId }) => libraryId === used?.libraryId)
    return !!library && library.latestRevisionId !== used?.revisionId
  })

  async function updateSelectedInstance() {
    if (node.value?.type !== 'INSTANCE') return
    updating.value = true
    try {
      await service.applyInstanceUpdate(editor, node.value.id)
    } catch (cause) {
      const error = cause instanceof Error ? cause.message : String(cause)
      toast.error(notificationMessages.get().operationFailed({ error }))
    } finally {
      updating.value = false
    }
  }

  return { available, updating, updateSelectedInstance }
}
