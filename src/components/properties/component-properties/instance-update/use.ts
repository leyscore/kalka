import { ref, type Ref } from 'vue'

import { libraryAssetKeyForComponent } from '@kalka/core/library'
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
    const main = node.value?.type === 'INSTANCE' && node.value.componentId
    const component = main ? editor.graph.getNode(main) : undefined
    const used = component?.librarySource?.identity
    if (!component || !used) return false
    const library = service.summaries.value.find(({ libraryId }) => libraryId === used.libraryId)
    if (!library || library.latestRevisionId === used.revisionId) return false
    return !!libraryAssetKeyForComponent(editor.graph, component.id)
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
