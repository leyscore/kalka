import { computed } from 'vue'

import { useInlineRename } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'

/** Renaming the open document where its name is shown. */
export function useDocumentNameRename(store: EditorStore) {
  // One name is edited, so the id it is edited under only says that it is.
  const key = 'document-name'
  const rename = useInlineRename<typeof key>((_key, name) => {
    store.state.documentName = name
  })

  return {
    rename,
    editingName: computed(() => rename.editingId.value === key),
    startRename: () => rename.start(key, store.state.documentName),
    commitRename: (event: Event) => rename.commit(key, event)
  }
}
