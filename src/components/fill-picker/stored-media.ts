import { useObjectUrl } from '@vueuse/core'
import { shallowRef, watch } from 'vue'

import { useEditorStore } from '@/app/editor/active-store'

/**
 * A URL for a file the document keeps under its hash, to preview it. The hash alone is followed,
 * as a stored file never changes; the URL is released with it.
 */
export function useStoredMedia(hash: () => string | undefined) {
  const store = useEditorStore()
  const file = shallowRef<Blob | null>(null)
  watch(
    hash,
    (key) => {
      const bytes = key ? store.getImage(key) : undefined
      file.value = bytes ? new Blob([bytes.slice()]) : null
    },
    { immediate: true }
  )
  return useObjectUrl(file)
}
