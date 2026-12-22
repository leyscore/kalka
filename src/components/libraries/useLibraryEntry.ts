import { computed, ref } from 'vue'

import type { EditorStore } from '@/app/editor/session'
import type { LibraryService } from '@/app/libraries'

export type LibraryManagerSection = 'browse' | 'updates'

/** Opens the libraries window, on the updates when some are waiting. */
export function useLibraryEntry(editor: EditorStore, service: LibraryService) {
  const open = ref(false)
  const initialSection = ref<LibraryManagerSection>('browse')

  const isOutdated = (library: { libraryId: string; latestRevisionId: string }) => {
    const used = editor.graph.enabledLibraries.get(library.libraryId)
    return used?.enabled === true && used.revisionId !== library.latestRevisionId
  }
  const updateCount = computed(() => {
    const outdated = service.summaries.value.filter(isOutdated)
    return Math.max(outdated.length, service.updates.value.length)
  })

  const openManager = () => {
    initialSection.value = updateCount.value > 0 ? 'updates' : 'browse'
    open.value = true
  }
  return { open, initialSection, updateCount, openManager }
}
