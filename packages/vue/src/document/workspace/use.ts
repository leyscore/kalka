import { useDocumentVisibility, useEventListener, useIntervalFn } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, readonly, ref, shallowRef, type Ref } from 'vue'

import { createDocumentPreviews } from '#vue/document/workspace/previews'
import type {
  DocumentWorkspaceItem,
  UseDocumentWorkspaceOptions
} from '#vue/document/workspace/types'

export type {
  DocumentWorkspaceItem,
  DocumentWorkspaceSource,
  UseDocumentWorkspaceOptions
} from '#vue/document/workspace/types'

/** The documents of a source with their previews, kept up to date while the component is there. */
export function useDocumentWorkspace<Item extends DocumentWorkspaceItem>({
  source,
  refreshInterval = 0,
  refreshOnFocus = true,
  refreshOnReconnect = true,
  ...previewOptions
}: UseDocumentWorkspaceOptions<Item>) {
  const documents = shallowRef<Item[]>([])
  const loading = ref(false)
  const error = shallowRef<unknown>(null)
  const lastRefreshedAt = shallowRef<Date | null>(null)
  const { reconcile, dispose, ...previews } = createDocumentPreviews(
    source,
    documents,
    previewOptions
  )

  let mounted = true
  /** The read of the list under way, which everyone who asks meanwhile shares. */
  let reading: Promise<void> | null = null
  /** The documents changed during that read, which may have missed it. */
  let isOutdated = false

  async function read(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      const items = await source.refresh()
      if (mounted && items) {
        reconcile(items)
        documents.value = items
        lastRefreshedAt.value = new Date()
      }
    } catch (reason) {
      if (mounted) error.value = reason
    }
  }

  /** Reads the list of documents, or joins the read under way. */
  function refresh(): Promise<void> {
    if (reading) return reading
    isOutdated = false
    reading = read().finally(() => {
      loading.value = false
      reading = null
      if (isOutdated && mounted) void refresh()
    })
    return reading
  }

  /** The documents changed: reads the list, once more if it is being read already. */
  function invalidate(): Promise<void> {
    isOutdated = reading !== null
    return refresh()
  }

  if (refreshOnFocus) useEventListener('focus', () => void invalidate())
  if (refreshOnReconnect) useEventListener('online', () => void invalidate())
  if (refreshInterval > 0) {
    const visibility = useDocumentVisibility()
    useIntervalFn(() => {
      if (visibility.value === 'visible') void invalidate()
    }, refreshInterval)
  }

  let unsubscribe: (() => void) | undefined
  onMounted(() => {
    unsubscribe = source.subscribe?.(() => void invalidate())
    void refresh()
  })
  onBeforeUnmount(() => {
    unsubscribe?.()
    mounted = false
    dispose()
  })

  return {
    documents: readonly(documents) as Readonly<Ref<readonly Item[]>>,
    hasDocuments: computed(() => documents.value.length > 0),
    loading: readonly(loading),
    error: readonly(error),
    lastRefreshedAt: readonly(lastRefreshedAt),
    refresh,
    invalidate,
    ...previews
  }
}
